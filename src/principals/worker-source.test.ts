// The source over a worker, with a fake worker process that runs the
// real worker loop over a fake budget: started on first use; a crash,
// a hang or an idle stop ends only that worker; copies are swept after
// every exit and before the waiting request is failed; the next open
// starts a fresh worker.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ActualError } from "../actual/errors.js";
import type { BudgetSource } from "../actual/types.js";
import type { LogEntry } from "../log/index.js";
import type { WorkerHandle } from "./fork.js";
import type { ToWorker, WorkerSpec } from "./protocol.js";
import { createWorkerLoop } from "./worker-loop.js";
import { createWorkerSource, type WorkerSource } from "./worker-source.js";

const KEY = `actual_${"S".repeat(43)}`;
const SPEC: WorkerSpec = {
  serverUrl: "https://actual.example.test",
  syncId: "sync-ana",
  apiKey: { value: KEY },
  tempRoot: "/tmp/root",
};

/** A fake worker process: the real loop, over a budget whose open can be held. */
class FakeWorker implements WorkerHandle {
  readonly pid = undefined;
  readonly received: ToWorker[] = [];
  readonly signals: string[] = [];
  held = false;
  /** Drops every message: the worker is hung. */
  hung = false;
  /** Opens wait for this, when set. */
  openGate: Promise<void> | undefined;
  #message: ((message: unknown) => void)[] = [];
  #exit: (() => void)[] = [];
  #gone = false;
  readonly #loop = createWorkerLoop({
    send: (message) => {
      // As IPC delivers: later, never in the sender's own tick.
      setTimeout(() => {
        if (!this.#gone) for (const l of this.#message) l(message);
      }, 0);
    },
    readFile: () => {
      throw new Error("no files here");
    },
    makeSource: (): BudgetSource => ({
      open: async () => {
        await this.openGate;
        return {
          accounts: async () => [
            {
              id: "a",
              name: "Checking",
              offBudget: false,
              closed: false,
              balance: 5,
            },
          ],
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
          close: async () => undefined,
        };
      },
      dispose: () => undefined,
    }),
  });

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
  kill(signal: NodeJS.Signals): void {
    this.signals.push(signal);
    // A hung worker ignores SIGTERM; nothing ignores SIGKILL.
    if (this.hung && signal !== "SIGKILL") return;
    this.exit();
  }
  hold(held: boolean): void {
    this.held = held;
  }
  #output: ((lines: number) => void)[] = [];
  onOutput(listener: (lines: number) => void): void {
    this.#output.push(listener);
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

function setup(overrides: { idleMs?: number; requestTimeoutMs?: number } = {}) {
  const workers: FakeWorker[] = [];
  const logged: LogEntry[] = [];
  const order: string[] = [];
  let sweeps = 0;
  let toSweep = 0;
  const source: WorkerSource = createWorkerSource({
    spawn: () => {
      const worker = new FakeWorker();
      workers.push(worker);
      return worker;
    },
    spec: SPEC,
    requestTimeoutMs: overrides.requestTimeoutMs ?? 1000,
    idleMs: overrides.idleMs ?? 5000,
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
  for (let i = 0; i < 100 && outcome === undefined; i += 1) {
    await vi.advanceTimersByTimeAsync(10);
  }
  if (outcome === undefined) throw new Error("did not settle");
  return outcome;
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("a worker source", () => {
  it("starts no worker until the first open, then sends the spec once", async () => {
    const { source, workers } = setup();
    expect(workers).toHaveLength(0);
    const { value: reader } = await settle(source.open());
    expect(workers).toHaveLength(1);
    expect(workers[0]?.received[0]).toEqual({ type: "init", spec: SPEC });
    expect(
      (await settle(reader?.accounts() ?? Promise.reject())).value,
    ).toEqual([
      {
        id: "a",
        name: "Checking",
        offBudget: false,
        closed: false,
        balance: 5,
      },
    ]);
    await settle(reader?.close() ?? Promise.resolve());
    // The same worker serves the next read.
    const again = await settle(source.open());
    await settle(again.value?.close() ?? Promise.resolve());
    expect(workers).toHaveLength(1);
    expect(workers[0]?.received.filter((m) => m.type === "init")).toHaveLength(
      1,
    );
  });

  it("holds the main process open only while a request waits", async () => {
    const { source, workers } = setup();
    const opening = source.open();
    expect(workers[0]?.held).toBe(true);
    const { value: reader } = await settle(opening);
    expect(workers[0]?.held).toBe(false);
    await settle(reader?.close() ?? Promise.resolve());
    expect(workers[0]?.held).toBe(false);
  });

  it("passes the adapter's errors on, by code", async () => {
    const { source } = setup();
    const { value: reader } = await settle(source.open());
    const { error } = await settle(reader?.format() ?? Promise.reject());
    expect(error).toBeInstanceOf(ActualError);
    expect((error as ActualError).code).toBe("actual-error");
  });

  it("refuses a second reader, and reads after close", async () => {
    const { source } = setup();
    const { value: reader } = await settle(source.open());
    expect((await settle(source.open())).error).toMatchObject({
      code: "already-open",
    });
    await settle(reader?.close() ?? Promise.resolve());
    expect(
      (await settle(reader?.accounts() ?? Promise.reject())).error,
    ).toMatchObject({
      code: "closed",
    });
  });
});

describe("a worker that crashes", () => {
  it("fails the waiting read after sweeping, and the next open starts a fresh worker", async () => {
    const { source, workers, logged, order, leaveCopy } = setup();
    const { value: reader } = await settle(source.open());
    const first = workers[0];
    if (first === undefined || reader === undefined)
      throw new Error("no worker");
    first.hung = true;
    const reading = reader.accounts();
    reading.catch(() => undefined);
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
    const next = await settle(source.open());
    expect(next.value).toBeDefined();
    expect(workers).toHaveLength(2);
  });

  it("fails an open whose worker dies while starting", async () => {
    const { source, workers } = setup();
    const opening = source.open();
    workers[0]?.exit();
    expect((await settle(opening)).error).toMatchObject({
      code: "worker-failed",
    });
    expect((await settle(source.open())).value).toBeDefined();
  });
});

describe("a worker that hangs", () => {
  it("is killed with SIGKILL after the request timeout, swept, and replaced next time", async () => {
    const { source, workers, logged, sweeps } = setup({
      requestTimeoutMs: 500,
    });
    const { value: reader } = await settle(source.open());
    const first = workers[0];
    if (first === undefined || reader === undefined)
      throw new Error("no worker");
    first.hung = true;
    const reading = reader.accounts();
    reading.catch(() => undefined);
    await vi.advanceTimersByTimeAsync(499);
    expect(first.signals).toEqual([]);
    const { error } = await settle(reading);
    expect(error).toMatchObject({ code: "timeout" });
    expect(first.signals).toEqual(["SIGKILL"]);
    expect(sweeps()).toBe(1);
    expect(logged).toContainEqual(
      expect.objectContaining({ event: "worker", code: "timeout" }),
    );
    await settle(reader.close());
    expect((await settle(source.open())).value).toBeDefined();
    expect(workers).toHaveLength(2);
  });

  it("times out its start too", async () => {
    const { source, workers } = setup({ requestTimeoutMs: 500 });
    const opening = source.open();
    const first = workers[0];
    if (first === undefined) throw new Error("no worker");
    first.hung = true;
    expect((await settle(opening)).error).toBeDefined();
    // The init was sent before it hung; only the open's timeout kills it.
    expect(first.signals).toContain("SIGKILL");
  });

  it("times out a slow open, the download held", async () => {
    const { source, workers } = setup({ requestTimeoutMs: 500 });
    let release = () => undefined as unknown;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const opening = source.open();
    if (workers[0]) workers[0].openGate = gate;
    expect((await settle(opening)).error).toMatchObject({ code: "timeout" });
    release();
  });
});

describe("an idle worker", () => {
  it("is stopped after the idle time with no reader open, and started again on next use", async () => {
    const { source, workers, logged } = setup({ idleMs: 1000 });
    const { value: reader } = await settle(source.open());
    // Open for longer than the idle time: never stopped while reading.
    await vi.advanceTimersByTimeAsync(3000);
    expect(workers[0]?.signals).toEqual([]);
    await settle(reader?.close() ?? Promise.resolve());
    // `settle` steps 10 ms at a time, so the close took up to 10.
    await vi.advanceTimersByTimeAsync(900);
    expect(workers[0]?.signals).toEqual([]);
    await vi.advanceTimersByTimeAsync(100);
    expect(workers[0]?.signals).toEqual(["SIGTERM"]);
    await vi.advanceTimersByTimeAsync(10);
    expect(logged).toContainEqual(
      expect.objectContaining({
        event: "worker",
        message: "Stopped an idle worker.",
      }),
    );
    expect((await settle(source.open())).value).toBeDefined();
    expect(workers).toHaveLength(2);
  });

  it("is killed when it ignores SIGTERM past the grace period", async () => {
    const { source, workers } = setup({ idleMs: 1000 });
    const { value: reader } = await settle(source.open());
    await settle(reader?.close() ?? Promise.resolve());
    const first = workers[0];
    if (first === undefined) throw new Error("no worker");
    first.hung = true;
    await vi.advanceTimersByTimeAsync(1200);
    expect(first.signals).toEqual(["SIGTERM", "SIGKILL"]);
  });
});

describe("stop and dispose", () => {
  it("stop ends the worker, waits for it, and refuses later opens", async () => {
    const { source, workers } = setup();
    const { value: reader } = await settle(source.open());
    await settle(reader?.close() ?? Promise.resolve());
    const stopped = await settle(source.stop());
    expect(stopped.error).toBeUndefined();
    expect(workers[0]?.gone).toBe(true);
    expect((await settle(source.open())).error).toMatchObject({
      code: "closed",
    });
  });

  it("stop waits for a hung worker until SIGKILL", async () => {
    const { source, workers } = setup();
    await settle(source.open());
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
    await settle(source.open());
    source.dispose();
    expect(workers[0]?.signals).toEqual(["SIGTERM"]);
  });
});

describe("a worker's stderr", () => {
  it("is logged as a count of lines, never as text", async () => {
    const { source, workers, logged } = setup();
    await settle(source.open());
    workers[0]?.write(2);
    expect(logged).toContainEqual({
      level: "warn",
      event: "worker",
      code: "worker-output",
      count: 2,
      message:
        "The worker wrote to stderr (Actual's library, likely); its text is not logged.",
    });
  });
});

describe("a failed start", () => {
  it("fails the open with the worker's reason and stops that worker", async () => {
    const workers: FakeWorker[] = [];
    const source = createWorkerSource({
      spawn: () => {
        const worker = new FakeWorker();
        workers.push(worker);
        return worker;
      },
      // A file the fake can't read: init fails in the real loop.
      spec: { ...SPEC, apiKey: { file: "/nowhere" } },
      requestTimeoutMs: 1000,
      idleMs: 5000,
      sweep: () => 0,
      log: { write: () => undefined },
    });
    const { error } = await settle(source.open());
    expect(error).toMatchObject({ code: "credential-unreadable" });
    expect(workers[0]?.signals).toEqual(["SIGTERM"]);
    await settle(source.open());
    expect(workers).toHaveLength(2);
  });
});
