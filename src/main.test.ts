// `configure` and `launch` with fakes: the configuration is read once
// and the variables removed; a refusal or a failed startup check logs
// why, without a value, and serves nothing.

import { describe, expect, it } from "vitest";
import type { BudgetSource } from "./actual/index.js";
import { ENV } from "./config.js";
import type { LogEntry } from "./log/index.js";
import {
  type ConfigureDeps,
  configure,
  type LaunchDeps,
  launch,
} from "./main.js";
import type { CheckFailure } from "./startup-check.js";

const KEY = `actual_${"C".repeat(43)}`;

const source: BudgetSource = {
  open: async () => {
    throw new Error("not opened in these tests");
  },
  dispose: () => undefined,
};

function configureDeps(env: Record<string, string | undefined>) {
  const logged: LogEntry[] = [];
  const given: ConfigureDeps = {
    env,
    log: { write: (entry) => logged.push(entry) },
    createSource: () => source,
  };
  return { given, logged };
}

function launchDeps(failure: CheckFailure | null) {
  const logged: LogEntry[] = [];
  let served = 0;
  let checked = 0;
  let now = 0;
  const given: LaunchDeps = {
    log: { write: (entry) => logged.push(entry) },
    version: "0.0.0",
    serve: () => {
      served += 1;
      return { close: async () => undefined };
    },
    clock: () => now,
    check: async (checking) => {
      expect(checking).toBe(source);
      checked += 1;
      now += 1234;
      return failure;
    },
  };
  return { given, logged, served: () => served, checked: () => checked };
}

const FULL = {
  [ENV.serverUrl]: "https://actual.example.test",
  [ENV.apiKey]: KEY,
  [ENV.syncId]: "00000000-0000-4000-8000-000000000000",
  [ENV.encryptionPassword]: "pw",
  HOME: "/home/test",
};

describe("configure", () => {
  it("makes the source and removes the variables it read", () => {
    const env: Record<string, string | undefined> = { ...FULL };
    const { given, logged } = configureDeps(env);
    expect(configure(given)).toEqual({ source, checkTimeoutMs: 12_000 });
    expect(env).toEqual({ HOME: "/home/test" });
    expect(logged).toEqual([]);
  });

  it("refuses, names the variable, and still removes the rest", () => {
    const env: Record<string, string | undefined> = { ...FULL };
    delete env[ENV.syncId];
    const { given, logged } = configureDeps(env);
    expect(configure(given)).toBeNull();
    expect(env).toEqual({ HOME: "/home/test" });
    expect(logged).toEqual([
      expect.objectContaining({
        level: "error",
        event: "start",
        outcome: "failed",
        message: expect.stringMatching(
          new RegExp(`^${ENV.syncId} is not set\\.`),
        ),
      }),
    ]);
    expect(JSON.stringify(logged)).not.toContain(KEY);
  });

  it("warns about a variable it doesn't read, by name only, and still starts", () => {
    const env: Record<string, string | undefined> = {
      ...FULL,
      ACTUAL_PASSWORD: "invented-server-password",
    };
    const { given, logged } = configureDeps(env);
    expect(configure(given)?.source).toBe(source);
    expect(logged).toEqual([
      expect.objectContaining({
        level: "warn",
        event: "start",
        message: expect.stringContaining("ACTUAL_PASSWORD"),
      }),
    ]);
    expect(JSON.stringify(logged)).not.toContain("invented-server-password");
    expect(env).toEqual({ HOME: "/home/test" });
  });
});

describe("configure's startup check limit", () => {
  it("is read from the environment", () => {
    const env = { ...FULL, [ENV.startTimeout]: "45" };
    expect(configure(configureDeps(env).given)?.checkTimeoutMs).toBe(45_000);
  });

  it("refuses a malformed one, naming it", () => {
    const env = { ...FULL, [ENV.startTimeout]: "soon" };
    const { given, logged } = configureDeps(env);
    expect(configure(given)).toBeNull();
    expect(logged[0]?.message).toMatch(
      new RegExp(`^${ENV.startTimeout} is wrong\\.`),
    );
  });
});

describe("launch", () => {
  it("checks the budget first, then serves and logs the start", async () => {
    const { given, logged, served, checked } = launchDeps(null);
    expect(await launch(source, given)).not.toBeNull();
    expect(checked()).toBe(1);
    expect(served()).toBe(1);
    expect(logged).toEqual([
      { level: "info", event: "start", outcome: "ok", durationMs: 1234 },
    ]);
  });

  it("serves nothing when the check fails, and logs its code and message", async () => {
    const failure: CheckFailure = {
      code: "auth-failed",
      message: "Actual refused the credential. Check ACTUAL_API_KEY.",
    };
    const { given, logged, served } = launchDeps(failure);
    expect(await launch(source, given)).toBeNull();
    expect(served()).toBe(0);
    expect(logged).toEqual([
      {
        level: "error",
        event: "start",
        outcome: "failed",
        code: "auth-failed",
        durationMs: 1234,
        message: failure.message,
      },
    ]);
  });
});
