// Asking which budgets a key opens, over a fake worker: the answer is heard
// once the worker is gone and its directory swept, and a worker that hangs,
// crashes or doesn't end is killed.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LogEntry } from "../log/index.js";
import { createBudgetLister } from "./budget-lister.js";
import type { WorkerHandle } from "./fork.js";
import type { ToWorker } from "./protocol.js";

const HOME = { syncId: "sync-home", name: "Home", encrypted: false };
const ASKED = {
  serverUrl: "https://actual.example.test",
  apiKey: { value: "a key" },
};

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

function setup(sends = true) {
  const events: string[] = [];
  const received: ToWorker[] = [];
  const logged: LogEntry[] = [];
  const message: ((message: unknown) => void)[] = [];
  const output: ((lines: number) => void)[] = [];
  const exits: (() => void)[] = [];
  const exit = () => {
    events.push("exit");
    for (const listener of exits.splice(0)) listener();
  };
  const worker: WorkerHandle = {
    pid: undefined,
    send: (sent) => {
      received.push(sent);
      return sends;
    },
    onMessage: (listener) => message.push(listener),
    onExit: (listener) => exits.push(listener),
    onOutput: (listener) => output.push(listener),
    hold: () => undefined,
    kill: (signal) => {
      events.push(signal);
      exit();
    },
  };
  const lister = createBudgetLister({
    spawn: () => worker,
    tempRoot: "/tmp/root",
    timeoutMs: 1000,
    endGraceMs: 100,
    sweep: () => {
      events.push("sweep");
      return 0;
    },
  });
  const list = () => {
    const answer = lister.list(ASKED, { write: (e) => logged.push(e) });
    answer.then(
      () => events.push("answered"),
      () => events.push("failed"),
    );
    return answer;
  };
  const says = (what: unknown) => {
    for (const listener of message) listener(what);
  };
  return { lister, list, says, exit, events, received, logged, output };
}

describe("asking which budgets a key opens", () => {
  it("answers once the worker is gone and swept", async () => {
    const { list, says, exit, events, received } = setup();
    const answer = list();
    says({ type: "budgets", budgets: [HOME] });
    await vi.advanceTimersByTimeAsync(50);
    expect(events).toEqual([]);
    exit();
    await expect(answer).resolves.toEqual([HOME]);
    expect(events).toEqual(["exit", "sweep", "answered"]);
    expect(received).toEqual([
      { type: "list-budgets", spec: { ...ASKED, tempRoot: "/tmp/root" } },
    ]);
  });

  it("fails as the worker does", async () => {
    const { list, says, exit } = setup();
    const answer = list();
    says({ type: "init-failed", error: { code: "auth-failed" } });
    exit();
    await expect(answer).rejects.toMatchObject({ code: "auth-failed" });
  });

  it("kills a worker that answered and doesn't end; the answer stands", async () => {
    const { list, says, events } = setup();
    const answer = list();
    says({ type: "budgets", budgets: [] });
    await vi.advanceTimersByTimeAsync(100);
    await expect(answer).resolves.toEqual([]);
    expect(events).toEqual(["SIGKILL", "exit", "sweep", "answered"]);
  });

  it("kills a worker that says nothing in time, or nothing it can read", async () => {
    const { list, says, events } = setup();
    const answer = expect(list()).rejects.toMatchObject({ code: "timeout" });
    says({ type: "budgets", budgets: [{ syncId: 1 }] });
    await vi.advanceTimersByTimeAsync(999);
    expect(events).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    await answer;
    expect(events).toEqual(["SIGKILL", "exit", "sweep", "failed"]);
  });

  it("fails when the worker crashes, or can't be asked", async () => {
    const crashed = setup();
    const answer = crashed.list();
    crashed.exit();
    await expect(answer).rejects.toMatchObject({ code: "worker-failed" });
    await expect(setup(false).list()).rejects.toMatchObject({
      code: "worker-failed",
    });
  });

  it("is stopped with the server, and asks nothing after", async () => {
    const { lister, list, events } = setup();
    const answer = expect(list()).rejects.toMatchObject({
      code: "worker-failed",
    });
    await lister.stop();
    await answer;
    expect(events).toEqual(["SIGKILL", "exit", "sweep", "failed"]);
    await expect(list()).rejects.toMatchObject({ code: "closed" });
  });

  it("logs that the worker wrote, never what", async () => {
    const { list, exit, output, logged } = setup();
    list().catch(() => undefined);
    for (const listener of output) listener(3);
    exit();
    expect(logged).toEqual([
      expect.objectContaining({ code: "worker-output", count: 3 }),
    ]);
  });
});
