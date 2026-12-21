// What the server refuses, through real MCP and real processes: a key
// Actual doesn't know (an error from the tool, saying so without the
// key), and a missing or malformed configuration (no start at all,
// naming what is wrong without its value).

import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { ENV } from "../../src/config.js";
import { context } from "./helpers.js";
import { envFor, leakedSecrets, logLines, startServer } from "./mcp.js";

const { ana, serverEntry } = context();

/** A well-formed API key no Actual server made. */
const unknownKey = `actual_${randomBytes(32).toString("base64url").slice(0, 43)}`;

describe("a key Actual doesn't know", () => {
  it("is a tool error saying Actual refused the credential, with no key in it", async () => {
    const server = await startServer(envFor(ana, { [ENV.apiKey]: unknownKey }));
    try {
      const result = await server.client.callTool({
        name: "list_accounts",
        arguments: {},
      });
      expect(result).toMatchObject({
        isError: true,
        content: [
          { type: "text", text: "auth-failed: Actual refused the credential." },
        ],
      });
      expect(logLines(server.stderr())).toContainEqual(
        expect.objectContaining({
          event: "tool",
          outcome: "failed",
          code: "auth-failed",
        }),
      );
      expect(
        leakedSecrets(`${server.stderr()}\n${JSON.stringify(result)}`, [
          unknownKey,
        ]),
      ).toEqual([]);
      expect(server.stdoutProblems()).toEqual([]);
    } finally {
      await server.close();
    }
  });
});

/** Runs the server with an environment and no client; resolves when it exits. */
function runWithout(env: Record<string, string>) {
  return new Promise<{ code: number | null; stdout: string; stderr: string }>(
    (resolve, reject) => {
      const child = spawn(process.execPath, [serverEntry], {
        env: { PATH: process.env.PATH ?? "", NODE_ENV: "production", ...env },
        stdio: ["pipe", "pipe", "pipe"],
      });
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (chunk: Buffer) => {
        stdout += chunk.toString("utf8");
      });
      child.stderr.on("data", (chunk: Buffer) => {
        stderr += chunk.toString("utf8");
      });
      child.on("error", reject);
      child.on("close", (code) => resolve({ code, stdout, stderr }));
    },
  );
}

describe("a missing or malformed configuration", () => {
  it.each([ENV.serverUrl, ENV.apiKey, ENV.syncId])(
    "refuses to start without %s, naming it",
    async (name) => {
      const env = envFor(ana);
      delete env[name];
      const { code, stdout, stderr } = await runWithout(env);
      expect(code).toBe(1);
      expect(stdout).toBe("");
      expect(logLines(stderr)).toEqual([
        expect.objectContaining({
          event: "start",
          outcome: "failed",
          message: `${name} is not set.`,
        }),
      ]);
      expect(leakedSecrets(stderr, [ana.apiKey])).toEqual([]);
    },
  );

  it("refuses a malformed API key without printing it", async () => {
    const malformed = `actual_${"x".repeat(10)}`;
    const { code, stdout, stderr } = await runWithout(
      envFor(ana, { [ENV.apiKey]: malformed }),
    );
    expect(code).toBe(1);
    expect(stdout).toBe("");
    expect(stderr).toContain("The API key is malformed.");
    expect(leakedSecrets(stderr, [malformed])).toEqual([]);
  });
});
