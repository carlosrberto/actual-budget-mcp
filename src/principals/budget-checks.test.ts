// Trying a credential that is nobody's yet, over fake workers: what each
// is started with, and that none outlives its answer or a stop.

import { describe, expect, it } from "vitest";
import type { LogEntry } from "../log/index.js";
import { createBudgetChecks } from "./budget-checks.js";
import type { WorkerHandle } from "./fork.js";
import type { ToWorker } from "./protocol.js";

function setup(answer: (sent: ToWorker) => unknown) {
  const received: ToWorker[] = [];
  const logged: LogEntry[] = [];
  let running = 0;
  const spawn = (): WorkerHandle => {
    const message: ((message: unknown) => void)[] = [];
    const exits: (() => void)[] = [];
    let alive = true;
    running += 1;
    const exit = () => {
      if (!alive) return;
      alive = false;
      running -= 1;
      for (const listener of exits) listener();
    };
    return {
      pid: undefined,
      send: (sent) => {
        received.push(sent);
        queueMicrotask(() => {
          const said = answer(sent);
          if (said === undefined) return;
          for (const listener of message) listener(said);
          if (sent.type === "list-budgets") exit();
        });
        return true;
      },
      onMessage: (listener) => message.push(listener),
      onExit: (listener) => exits.push(listener),
      onOutput: () => undefined,
      hold: () => undefined,
      // As a process does: not before the call that kills it returns.
      kill: () => queueMicrotask(exit),
    };
  };
  const checks = createBudgetChecks({
    serverUrl: "https://actual.example.test",
    spawn,
    tempRoot: "/tmp/root",
    timeoutMs: 1000,
    sweep: () => 0,
  });
  const log = { write: (entry: LogEntry) => logged.push(entry) };
  return { checks, log, logged, received, running: () => running };
}

/** Answers as a worker does; `open` fails with `code`, when given. */
const worker = (code?: string) => (sent: ToWorker) => {
  if (sent.type === "init") return { type: "ready" };
  if (sent.type !== "call") return undefined;
  const { id, method } = sent;
  return method === "open" && code !== undefined
    ? { type: "error", id, error: { code } }
    : { type: "result", id, value: null };
};

const BUDGET = {
  apiKey: "a key",
  syncId: "sync-home",
  encryptionPassword: "a password",
};

describe("trying a credential", () => {
  it("lists what the key opens, at the one server", async () => {
    const { checks, log, received, running } = setup(() => ({
      type: "budgets",
      budgets: [],
    }));
    await expect(checks.list("a key", log)).resolves.toEqual([]);
    expect(received).toMatchObject([
      {
        type: "list-budgets",
        spec: {
          serverUrl: "https://actual.example.test",
          apiKey: { value: "a key" },
        },
      },
    ]);
    expect(running()).toBe(0);
  });

  it("opens the budget and closes it, and leaves no worker", async () => {
    const { checks, log, received, running, logged } = setup(worker());
    await checks.open(BUDGET, log);
    expect(received[0]).toMatchObject({
      type: "init",
      spec: {
        serverUrl: "https://actual.example.test",
        syncId: "sync-home",
        apiKey: { value: "a key" },
        encryptionPassword: { value: "a password" },
      },
    });
    const calls = received
      .slice(1)
      .map((sent) => "method" in sent && sent.method);
    expect(calls).toEqual(["open", "close"]);
    expect(running()).toBe(0);
    expect(JSON.stringify(logged)).not.toMatch(/a key|a password/);
  });

  it("fails as opening does, and leaves no worker", async () => {
    const { checks, log, running } = setup(worker("encryption-failed"));
    await expect(checks.open(BUDGET, log)).rejects.toMatchObject({
      code: "encryption-failed",
    });
    expect(running()).toBe(0);
  });

  it("ends what is being tried when it stops", async () => {
    const { checks, log, running } = setup(() => undefined);
    const opening = expect(checks.open(BUDGET, log)).rejects.toThrow();
    const listing = expect(checks.list("a key", log)).rejects.toThrow();
    await new Promise((later) => setTimeout(later, 5));
    await checks.stop();
    await Promise.all([opening, listing]);
    expect(running()).toBe(0);
  });
});
