// The source over workers, with fake worker processes that run the
// real worker loop over a fake budget: a worker per read, started by
// the open and gone when the close resolves; one read at a time per
// person, whoever asks, with the wait under a timeout; a crash or a
// hang ends only that worker, copies are swept after every exit and
// before the waiting request is failed; a worker that never starts is
// killed at the request timeout.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EditableSource } from "../actual/editable.js";
import { ActualError } from "../actual/errors.js";
import type { LogEntry } from "../log/index.js";
import { fakeEditor, fakeReader } from "../testing/fake-reader.js";
import { row } from "../testing/rows.js";
import { budgetAccess } from "../tools/budget-access.js";
import type { WorkerHandle } from "./fork.js";
import type { ToWorker, WorkerSpec } from "./protocol.js";
import { createWorkerLoop } from "./worker-loop.js";
import {
  createWorkerSource,
  DEFAULT_MAX_WAITING,
  type WorkerSource,
} from "./worker-source.js";

const KEY = `actual_${"S".repeat(43)}`;
const SPEC: WorkerSpec = {
  serverUrl: "https://actual.example.test",
  syncId: "sync-user",
  apiKey: { value: KEY },
  tempRoot: "/tmp/root",
};

const CHECKING = {
  id: "a",
  name: "Checking",
  offBudget: false,
  closed: false,
  balance: 5,
};

interface FakeOptions {
  /** Hung from the start: it never even reads its init. */
  readonly hungFromStart?: boolean;
  /** It ignores SIGTERM and never ends by itself: only SIGKILL ends it. */
  readonly stubborn?: boolean;
  /** Its budget's open fails, as with a refused key. */
  readonly openFails?: boolean;
}

/** A fake worker process: the real loop, over a budget whose open can be held. */
class FakeWorker implements WorkerHandle {
  readonly pid = undefined;
  readonly received: ToWorker[] = [];
  readonly signals: string[] = [];
  held = false;
  /** Drops every message: the worker is hung. */
  hung: boolean;
  /** Opens wait for this, when set. */
  openGate: Promise<void> | undefined;
  /** Changes wait for this, when set. */
  changeGate: Promise<void> | undefined;
  readonly #stubborn: boolean;
  readonly #openFails: boolean;
  #message: ((message: unknown) => void)[] = [];
  #exit: (() => void)[] = [];
  #output: ((lines: number) => void)[] = [];
  #gone = false;
  readonly #loop = createWorkerLoop({
    send: (message, afterSent) => {
      // As IPC delivers: later, never in the sender's own tick.
      setTimeout(() => {
        if (this.#gone) return;
        for (const l of this.#message) l(message);
        afterSent?.();
      }, 0);
    },
    finish: () => {
      if (!this.#stubborn) this.exit();
    },
    readFile: () => {
      throw new Error("no files here");
    },
    makeList: () => {
      throw new Error("no list here");
    },
    makeSource: (): EditableSource => ({
      openToEdit: async () =>
        fakeEditor({
          accounts: async () => [CHECKING],
          setCategory: async ({ transactionId, from }) => {
            await this.changeGate;
            if (from !== null) throw new ActualError("changed-since");
            return { transaction: row({ id: transactionId }), changed: true };
          },
        }),
      open: async () => {
        await this.openGate;
        if (this.#openFails) throw new ActualError("auth-failed");
        return fakeReader({
          accounts: async () => [CHECKING],
          accountTotals: async () => ({
            all: 5,
            onBudget: 5,
            offBudget: 0,
            closed: 0,
          }),
          format: async () => {
            throw new ActualError("actual-error");
          },
          transactions: async () => [],
        });
      },
      dispose: () => undefined,
    }),
  });

  constructor(options: FakeOptions = {}) {
    this.hung = options.hungFromStart ?? false;
    this.#stubborn = options.stubborn ?? false;
    this.#openFails = options.openFails ?? false;
  }

  send(message: ToWorker): boolean {
    if (this.#gone) return false;
    this.received.push(message);
    if (!this.hung) void this.#loop.handle(message);
    return true;
  }
  onMessage(listener: (message: unknown) => void): void {
    this.#message.push(listener);
  }
  onExit(listener: () => void): void {
    this.#exit.push(listener);
  }
  onOutput(listener: (lines: number) => void): void {
    this.#output.push(listener);
  }
  kill(signal: NodeJS.Signals): void {
    this.signals.push(signal);
    // A hung or stubborn worker ignores SIGTERM; nothing ignores SIGKILL.
    if ((this.hung || this.#stubborn) && signal !== "SIGKILL") return;
    this.exit();
  }
  hold(held: boolean): void {
    this.held = held;
  }
  /** The worker writes to stderr. */
  write(lines: number): void {
    for (const l of this.#output) l(lines);
  }
  /** The process ends, whatever it was doing. */
  exit(): void {
    if (this.#gone) return;
    this.#gone = true;
    setTimeout(() => {
      for (const l of this.#exit) l();
    }, 0);
  }
  get gone(): boolean {
    return this.#gone;
  }
}

function setup(
  overrides: {
    requestTimeoutMs?: number;
    spec?: () => WorkerSpec;
    after?: Promise<void>;
    writes?: boolean;
  } = {},
  options: FakeOptions = {},
) {
  const workers: FakeWorker[] = [];
  /** For each start: whether every worker before it was gone by then. */
  const startedClean: boolean[] = [];
  const logged: LogEntry[] = [];
  const order: string[] = [];
  let sweeps = 0;
  let toSweep = 0;
  const source: WorkerSource = createWorkerSource({
    spawn: () => {
      startedClean.push(workers.every((worker) => worker.gone));
      const worker = new FakeWorker(options);
      workers.push(worker);
      return worker;
    },
    spec: overrides.spec ?? (() => SPEC),
    after: overrides.after,
    ...(overrides.writes === undefined ? {} : { writes: overrides.writes }),
    requestTimeoutMs: overrides.requestTimeoutMs ?? 1000,
    stopGraceMs: 100,
    sweep: () => {
      sweeps += 1;
      order.push("sweep");
      const count = toSweep;
      toSweep = 0;
      return count;
    },
    log: { write: (entry) => logged.push(entry) },
  });
  return {
    source,
    workers,
    startedClean,
    logged,
    order,
    sweeps: () => sweeps,
    leaveCopy: () => {
      toSweep = 1;
    },
  };
}

/** Runs timers until a promise settles; returns what it settled with. */
async function settle<T>(
  promise: Promise<T>,
): Promise<{ value?: T; error?: unknown }> {
  let outcome: { value?: T; error?: unknown } | undefined;
  promise.then(
    (value) => {
      outcome = { value };
    },
    (error) => {
      outcome = { error };
    },
  );
  for (let i = 0; i < 300 && outcome === undefined; i += 1) {
    await vi.advanceTimersByTimeAsync(10);
  }
  if (outcome === undefined) throw new Error("did not settle");
  return outcome;
}

/** Lets an open get past its turn in the queue, to its worker's start. */
async function flush(): Promise<void> {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
}

async function opened(source: WorkerSource) {
  const { value, error } = await settle(source.open());
  if (value === undefined) throw error;
  return value;
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("a worker per read", () => {
  it("starts none until an open, then one per open, each sent the spec once", async () => {
    const { source, workers } = setup();
    expect(workers).toHaveLength(0);
    const reader = await opened(source);
    expect(workers).toHaveLength(1);
    expect(workers[0]?.received[0]).toEqual({ type: "init", spec: SPEC });
    expect((await settle(reader.accounts())).value).toEqual([CHECKING]);
    await settle(reader.close());
    const again = await opened(source);
    await settle(again.close());
    expect(workers).toHaveLength(2);
    for (const worker of workers) {
      expect(worker.received.filter((m) => m.type === "init")).toHaveLength(1);
    }
  });

  it("closes only once the worker is gone, which removed the copy as it went", async () => {
    const { source, workers, logged } = setup();
    const reader = await opened(source);
    await settle(reader.close());
    expect(workers[0]?.gone).toBe(true);
    // An ordinary end is not news.
    expect(logged.filter((e) => e.code !== undefined)).toEqual([]);
  });

  it("kills a worker that doesn't end after its close, past the grace period", async () => {
    const { source, workers } = setup({}, { stubborn: true });
    const reader = await opened(source);
    await settle(reader.close());
    expect(workers[0]?.signals).toEqual(["SIGTERM", "SIGKILL"]);
  });

  it("holds the main process open only while a worker starts, answers or ends", async () => {
    const { source, workers } = setup();
    const opening = source.open();
    await flush();
    expect(workers[0]?.held).toBe(true);
    const { value: reader } = await settle(opening);
    if (reader === undefined) throw new Error("no reader");
    expect(workers[0]?.held).toBe(false);
    const reading = reader.accounts();
    expect(workers[0]?.held).toBe(true);
    await settle(reading);
    expect(workers[0]?.held).toBe(false);
  });

  it("passes the adapter's errors on, by code", async () => {
    const { source } = setup();
    const reader = await opened(source);
    const { error } = await settle(reader.format());
    expect(error).toBeInstanceOf(ActualError);
    expect((error as ActualError).code).toBe("actual-error");
  });

  it("refuses reads after close", async () => {
    const { source } = setup();
    const reader = await opened(source);
    await settle(reader.close());
    expect((await settle(reader.accounts())).error).toMatchObject({
      code: "closed",
    });
  });
});

describe("a failed open", () => {
  it("ends its worker, which holds the person's credential, even one that won't end by itself", async () => {
    const { source, workers } = setup({}, { stubborn: true, openFails: true });
    const { error } = await settle(source.open());
    expect(error).toMatchObject({ code: "auth-failed" });
    expect(workers[0]?.signals).toEqual(["SIGTERM", "SIGKILL"]);
    expect(workers[0]?.gone).toBe(true);
  });
});

describe("one read at a time per person", () => {
  it("gives the turn up only once the worker before is gone", async () => {
    const { source, startedClean } = setup({}, { stubborn: true });
    const first = await opened(source);
    const second = source.open();
    await settle(first.close());
    await settle(second);
    expect(startedClean).toEqual([true, true]);
  });

  it("after a failed open too", async () => {
    const { source, startedClean } = setup(
      {},
      { stubborn: true, openFails: true },
    );
    const first = source.open();
    const second = source.open();
    await settle(first);
    await settle(second);
    expect(startedClean).toEqual([true, true]);
  });

  it("refuses an open past the line's limit, at once", async () => {
    const { source } = setup();
    const first = await opened(source);
    const waiting = Array.from({ length: DEFAULT_MAX_WAITING }, () =>
      source.open(),
    );
    for (const open of waiting) open.catch(() => undefined);
    const { error } = await settle(source.open());
    expect(error).toMatchObject({ code: "busy" });
    await settle(first.close());
    for (const open of waiting) {
      const { value } = await settle(open);
      await settle(value?.close() ?? Promise.resolve());
    }
  });

  it("queues a second open, from another access, until the first reader closes", async () => {
    const { source, workers } = setup();
    const events: string[] = [];
    // Two accesses over one source, as two requests for one person.
    const first = budgetAccess(source);
    const second = budgetAccess(source);
    const one = first.read(async (budget) => {
      events.push("one reads");
      await budget.accounts();
      events.push("one done");
      return 1;
    });
    const two = second.read(async (budget) => {
      events.push("two reads");
      await budget.accounts();
      return 2;
    });
    expect((await settle(one)).value).toBe(1);
    expect((await settle(two)).value).toBe(2);
    expect(events).toEqual(["one reads", "one done", "two reads"]);
    expect(workers).toHaveLength(2);
  });

  it("times a waiting open out, and keeps the queue in order after it", async () => {
    const { source } = setup({ requestTimeoutMs: 500 });
    const first = await opened(source);
    const waiting = source.open();
    waiting.catch(() => undefined);
    const { error } = await settle(waiting);
    expect(error).toMatchObject({ code: "timeout" });
    expect((error as Error).message).toContain("Another read");
    // The first reader still works, and the next open waits for it.
    expect((await settle(first.accounts())).value).toEqual([CHECKING]);
    const third = source.open();
    let thirdOpened = false;
    void third.then(() => {
      thirdOpened = true;
    });
    await vi.advanceTimersByTimeAsync(100);
    expect(thirdOpened).toBe(false);
    await settle(first.close());
    const { value } = await settle(third);
    expect(value).toBeDefined();
  });

  it("lets the next open through when an open fails", async () => {
    const { source, workers } = setup({ requestTimeoutMs: 500 });
    const failing = source.open();
    await flush();
    if (workers[0]) workers[0].openGate = new Promise(() => undefined);
    // Asked later, so its own wait would outlast the first open's.
    await vi.advanceTimersByTimeAsync(300);
    const next = source.open();
    expect((await settle(failing)).error).toMatchObject({ code: "timeout" });
    expect((await settle(next)).value).toBeDefined();
  });
});

describe("a worker that crashes", () => {
  it("fails the waiting read after sweeping, and the next open starts a fresh worker", async () => {
    const { source, workers, logged, order, leaveCopy } = setup();
    const reader = await opened(source);
    const first = workers[0];
    if (first === undefined) throw new Error("no worker");
    first.hung = true;
    const reading = reader.accounts();
    reading.catch(() => order.push("failed"));
    leaveCopy();
    first.exit();
    const { error } = await settle(reading);
    expect(error).toMatchObject({ code: "worker-failed" });
    expect(order).toEqual(["sweep", "failed"]);
    expect(logged).toContainEqual(
      expect.objectContaining({ event: "worker", code: "worker-failed" }),
    );
    expect(logged).toContainEqual(
      expect.objectContaining({ event: "sweep", count: 1 }),
    );
    // Closing the dead reader is quiet, and the next open is a new worker.
    await settle(reader.close());
    await opened(source);
    expect(workers).toHaveLength(2);
  });

  it("fails an open whose worker dies while starting", async () => {
    const { source, workers } = setup();
    const opening = source.open();
    await flush();
    workers[0]?.exit();
    expect((await settle(opening)).error).toMatchObject({
      code: "worker-failed",
    });
    await opened(source);
  });
});

describe("a worker that hangs", () => {
  it("is killed with SIGKILL after the request timeout, swept, and replaced next time", async () => {
    const { source, workers, logged, sweeps } = setup({
      requestTimeoutMs: 500,
    });
    const reader = await opened(source);
    const first = workers[0];
    if (first === undefined) throw new Error("no worker");
    first.hung = true;
    const reading = reader.accounts();
    reading.catch(() => undefined);
    await vi.advanceTimersByTimeAsync(490);
    expect(first.signals).toEqual([]);
    const { error } = await settle(reading);
    expect(error).toMatchObject({ code: "timeout" });
    expect(first.signals).toEqual(["SIGKILL"]);
    expect(sweeps()).toBe(1);
    expect(logged).toContainEqual(
      expect.objectContaining({ event: "worker", code: "timeout" }),
    );
    await settle(reader.close());
    await opened(source);
    expect(workers).toHaveLength(2);
  });

  it("is killed when it never starts: the start has its own timeout", async () => {
    const { source, workers } = setup(
      { requestTimeoutMs: 500 },
      { hungFromStart: true },
    );
    const opening = source.open();
    opening.catch(() => undefined);
    await vi.advanceTimersByTimeAsync(490);
    expect(workers[0]?.signals).toEqual([]);
    const { error } = await settle(opening);
    expect(error).toMatchObject({ code: "timeout" });
    expect(workers[0]?.signals).toContain("SIGKILL");
    expect(workers[0]?.received.map((m) => m.type)).toEqual(["init"]);
  });

  it("times out a slow open, the download held", async () => {
    const { source, workers } = setup({ requestTimeoutMs: 500 });
    const opening = source.open();
    await flush();
    if (workers[0]) workers[0].openGate = new Promise(() => undefined);
    expect((await settle(opening)).error).toMatchObject({ code: "timeout" });
  });
});

describe("stop and dispose", () => {
  it("stop ends the worker, waits for it, and refuses later opens", async () => {
    const { source, workers } = setup();
    await opened(source);
    expect((await settle(source.stop())).error).toBeUndefined();
    expect(workers[0]?.gone).toBe(true);
    expect((await settle(source.open())).error).toMatchObject({
      code: "closed",
    });
  });

  it("stop waits for a hung worker until SIGKILL", async () => {
    const { source, workers } = setup();
    await opened(source);
    const first = workers[0];
    if (first === undefined) throw new Error("no worker");
    first.hung = true;
    await settle(source.stop());
    expect(first.signals).toEqual(["SIGTERM", "SIGKILL"]);
  });

  it("stop with no worker started is immediate", async () => {
    const { source, workers } = setup();
    await settle(source.stop());
    expect(workers).toHaveLength(0);
  });

  it("dispose signals the worker at once", async () => {
    const { source, workers } = setup();
    await opened(source);
    source.dispose();
    expect(workers[0]?.signals).toEqual(["SIGTERM"]);
  });
});

describe("a worker's stderr", () => {
  it("is logged once, at its exit, as a count of lines, never as text", async () => {
    const { source, workers, logged } = setup();
    const reader = await opened(source);
    workers[0]?.write(2);
    workers[0]?.write(3);
    expect(logged.filter((e) => e.code === "worker-output")).toEqual([]);
    await settle(reader.close());
    expect(logged.filter((e) => e.code === "worker-output")).toEqual([
      {
        level: "warn",
        event: "worker",
        code: "worker-output",
        count: 5,
        message:
          "The worker wrote to stderr (Actual's library, likely); its text is not logged.",
      },
    ]);
  });
});

describe("a failed start", () => {
  it("fails the open with the worker's reason and stops that worker", async () => {
    // A file the fake can't read: init fails in the real loop.
    const { source, workers } = setup({
      spec: () => ({ ...SPEC, apiKey: { file: "/nowhere" } }),
    });
    const { error } = await settle(source.open());
    expect(error).toMatchObject({ code: "credential-unreadable" });
    expect(workers[0]?.signals).toEqual(["SIGTERM"]);
    await settle(source.open());
    expect(workers).toHaveLength(2);
  });
});

describe("a change", () => {
  const ASKED = { transactionId: "t", from: null, to: "c" };

  async function openedToEdit(source: WorkerSource) {
    const { value, error } = await settle(source.openToEdit());
    if (value === undefined) throw error;
    return value;
  }

  it.each([undefined, false])(
    "is refused with writes %j, before any worker starts",
    async (writes) => {
      const { source, workers } = setup(writes === undefined ? {} : { writes });
      const { error } = await settle(source.openToEdit());
      expect(error).toMatchObject({ code: "writes-off" });
      expect(workers).toHaveLength(0);
    },
  );

  it("has a worker of its own, the only one told that it may write", async () => {
    const { source, workers } = setup({ writes: true });
    const reader = await opened(source);
    await settle(reader.close());
    const editor = await openedToEdit(source);
    expect((await settle(editor.accounts())).value).toEqual([CHECKING]);
    expect((await settle(editor.setCategory(ASKED))).value).toMatchObject({
      changed: true,
      transaction: { id: "t" },
    });
    await settle(editor.close());
    expect(workers.map(({ received }) => received[0])).toEqual([
      { type: "init", spec: SPEC },
      { type: "init", spec: { ...SPEC, writes: true } },
    ]);
  });

  it("waits its turn like a read", async () => {
    const { source, startedClean } = setup({ writes: true });
    const reader = await opened(source);
    const editing = source.openToEdit();
    await settle(reader.close());
    await settle(editing);
    expect(startedClean).toEqual([true, true]);
  });

  it("that is refused says why, as the worker did", async () => {
    const { source } = setup({ writes: true });
    const editor = await openedToEdit(source);
    const { error } = await settle(
      editor.setCategory({ ...ASKED, from: "other" }),
    );
    expect(error).toMatchObject({ code: "changed-since" });
  });

  it("cut short by a crash or a timeout may have been saved, and says so", async () => {
    for (const cut of ["crash", "timeout"]) {
      const { source, workers } = setup({
        writes: true,
        requestTimeoutMs: 500,
      });
      const editor = await openedToEdit(source);
      const [worker] = workers;
      if (worker === undefined) throw new Error("no worker");
      worker.changeGate = new Promise(() => undefined);
      const changing = editor.setCategory(ASKED);
      changing.catch(() => undefined);
      if (cut === "crash") worker.exit();
      expect((await settle(changing)).error).toMatchObject({
        code: "write-unconfirmed",
      });
      // A read cut short is still a plain failure.
      expect((await settle(editor.accounts())).error).not.toMatchObject({
        code: "write-unconfirmed",
      });
      await settle(editor.close());
    }
  });
});

describe("what a worker is sent", () => {
  it("is asked for as each one starts, and not before", async () => {
    let asked = 0;
    const { source, workers } = setup({
      spec: () => {
        asked += 1;
        return { ...SPEC, syncId: `sync-${asked}` };
      },
    });
    expect(asked).toBe(0);
    for (const nth of [1, 2]) {
      const reader = await opened(source);
      expect(asked).toBe(nth);
      expect(workers.at(-1)?.received[0]).toMatchObject({
        spec: { syncId: `sync-${nth}` },
      });
      await settle(reader.close());
    }
  });

  it("that can't be had fails the open, starts no worker, and holds up nobody", async () => {
    const { source, workers } = setup({
      spec: () => {
        throw new ActualError("credential-unreadable");
      },
    });
    for (const _ of [1, 2]) {
      expect((await settle(source.open())).error).toMatchObject({
        code: "credential-unreadable",
      });
    }
    expect(workers).toHaveLength(0);
  });
});

describe("a source made after another", () => {
  it("starts no worker until the other's are gone", async () => {
    let gone: () => void = () => undefined;
    const after = new Promise<void>((resolve) => {
      gone = resolve;
    });
    const { source, workers } = setup({ after });
    const opening = source.open();
    await vi.advanceTimersByTimeAsync(100);
    expect(workers).toHaveLength(0);
    gone();
    expect((await settle(opening)).error).toBeUndefined();
    expect(workers).toHaveLength(1);
  });

  it("starts none at all when it was itself stopped meanwhile", async () => {
    let gone: () => void = () => undefined;
    const after = new Promise<void>((resolve) => {
      gone = resolve;
    });
    const { source, workers } = setup({ after });
    const opening = source.open();
    source.dispose();
    gone();
    expect((await settle(opening)).error).toMatchObject({ code: "closed" });
    expect(workers).toHaveLength(0);
  });
});
