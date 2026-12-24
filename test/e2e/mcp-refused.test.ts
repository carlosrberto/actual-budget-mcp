// What the server refuses before it serves, through real processes: a
// missing or malformed configuration (no start at all, naming what is
// wrong without its value). What the startup check refuses against the
// real Actual is mcp-start-check.test.ts.

import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { ENV } from "../../src/config.js";
import { context } from "./helpers.js";
import { envFor, leakedSecrets, logLines, runToExit } from "./mcp.js";

const { userA } = context();

describe("a missing or malformed configuration", () => {
  it.each([ENV.serverUrl, ENV.apiKey, ENV.syncId])(
    "refuses to start without %s, naming it",
    async (name) => {
      const env = envFor(userA);
      delete env[name];
      const { code, stdout, stderr } = await runToExit(env);
      expect(code).toBe(1);
      expect(stdout).toBe("");
      expect(logLines(stderr)).toEqual([
        expect.objectContaining({
          event: "start",
          outcome: "failed",
          message: expect.stringMatching(new RegExp(`^${name} is not set\\.`)),
        }),
      ]);
      expect(leakedSecrets(stderr, [userA.apiKey])).toEqual([]);
    },
  );

  it("refuses a malformed API key without printing it", async () => {
    const malformed = `actual_${"x".repeat(10)}`;
    const { code, stdout, stderr } = await runToExit(
      envFor(userA, { [ENV.apiKey]: malformed }),
    );
    expect(code).toBe(1);
    expect(stdout).toBe("");
    expect(logLines(stderr)).toEqual([
      expect.objectContaining({
        event: "start",
        outcome: "failed",
        message: expect.stringMatching(
          new RegExp(`^${ENV.apiKey} is wrong\\.`),
        ),
      }),
    ]);
    expect(leakedSecrets(stderr, [malformed])).toEqual([]);
  });

  it("refuses a server URL without a scheme, before contacting anything", async () => {
    const { code, stdout, stderr } = await runToExit(
      envFor(userA, { [ENV.serverUrl]: "actual.example.test" }),
    );
    expect(code).toBe(1);
    expect(stdout).toBe("");
    expect(stderr).toContain(`${ENV.serverUrl} is wrong.`);
    expect(leakedSecrets(stderr, [userA.apiKey])).toEqual([]);
  });
});

describe("an unsupported Node", () => {
  it("is refused with the whole message on a piped stderr, before anything loads", () => {
    // Node 24.14 as the version check sees it; the real one runs.
    const pretend =
      'data:text/javascript,Object.defineProperty(process.versions,"node",{value:"24.14.0"})';
    const result = spawnSync(
      process.execPath,
      ["--import", pretend, context().serverEntry],
      {
        env: { PATH: process.env.PATH ?? "", ...envFor(userA) },
        encoding: "utf8",
      },
    );
    expect(result.status).toBe(1);
    expect(result.stdout).toBe("");
    expect(result.stderr).toMatch(
      /^actual-budget-mcp needs Node \^26\.0\.0; this is Node 24\.14\.0\..*docs\/install\.md\n$/,
    );
  });
});
