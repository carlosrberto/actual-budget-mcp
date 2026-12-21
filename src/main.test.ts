// `start` with fakes: the configuration is read once and the variables
// removed, a refusal logs why without a value and serves nothing.

import { describe, expect, it } from "vitest";
import type { BudgetSource } from "./actual/index.js";
import { ENV } from "./config.js";
import type { LogEntry } from "./log/index.js";
import { type StartDeps, start } from "./main.js";

const KEY = `actual_${"C".repeat(43)}`;

function deps(env: Record<string, string | undefined>) {
  const logged: LogEntry[] = [];
  let served = 0;
  const source: BudgetSource = {
    open: async () => {
      throw new Error("not opened in these tests");
    },
    dispose: () => undefined,
  };
  const given: StartDeps = {
    env,
    log: { write: (entry) => logged.push(entry) },
    version: "0.0.0",
    createSource: () => source,
    serve: () => {
      served += 1;
      return { close: async () => undefined };
    },
    clock: () => 0,
  };
  return { given, logged, served: () => served, source };
}

const FULL = {
  [ENV.serverUrl]: "https://actual.example.test",
  [ENV.apiKey]: KEY,
  [ENV.syncId]: "00000000-0000-4000-8000-000000000000",
  [ENV.encryptionPassword]: "pw",
  HOME: "/home/test",
};

describe("start", () => {
  it("serves, logs the start, and removes the variables it read", () => {
    const env: Record<string, string | undefined> = { ...FULL };
    const { given, logged, served, source } = deps(env);
    const started = start(given);
    expect(started?.source).toBe(source);
    expect(served()).toBe(1);
    expect(env).toEqual({ HOME: "/home/test" });
    expect(logged).toEqual([{ level: "info", event: "start", outcome: "ok" }]);
  });

  it("refuses without serving, names the variable, and still removes the rest", () => {
    const env: Record<string, string | undefined> = { ...FULL };
    delete env[ENV.syncId];
    const { given, logged, served } = deps(env);
    expect(start(given)).toBeNull();
    expect(served()).toBe(0);
    expect(env).toEqual({ HOME: "/home/test" });
    expect(logged).toEqual([
      {
        level: "error",
        event: "start",
        outcome: "failed",
        message: `${ENV.syncId} is not set.`,
      },
    ]);
    expect(JSON.stringify(logged)).not.toContain(KEY);
  });
});
