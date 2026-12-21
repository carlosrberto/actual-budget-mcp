// The check at start, against the real Actual: the server opens the
// person's budget once before it serves. A wrong key, sync id or
// encryption password, or a server it can't reach, stops it with exit
// code 1, nothing on stdout, and one log line naming the variable to
// check, never a value; and its budget copy is gone. Each server gets
// its own empty TMPDIR to watch.

import { randomBytes } from "node:crypto";
import { mkdtemp, readdir } from "node:fs/promises";
import { createServer, type Server, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { afterAll, describe, expect, it } from "vitest";
import { COPY_PREFIX } from "../../src/actual/copies.js";
import { ENV } from "../../src/config.js";
import { CHECK_TIMEOUT_MS } from "../../src/startup-check.js";
import { context } from "./helpers.js";
import {
  envFor,
  leakedSecrets,
  logLines,
  runToExit,
  spawnServer,
  startServer,
} from "./mcp.js";

const { ana, ben } = context();
const SECRETS = [ana.apiKey, ben.apiKey, ben.encryptionPassword ?? ""];

/** A well-formed API key no Actual server made. */
const unknownKey = `actual_${randomBytes(32).toString("base64url").slice(0, 43)}`;

async function freshTmp(): Promise<string> {
  return mkdtemp(join(tmpdir(), "e2e-check-"));
}

/** Runs a server that should fail its check; returns its one log line. */
async function failedStart(env: Record<string, string>, secrets: string[]) {
  const dir = await freshTmp();
  const { code, stdout, stderr } = await runToExit({ ...env, TMPDIR: dir });
  expect(code).toBe(1);
  expect(stdout).toBe("");
  expect(await readdir(dir)).toEqual([]);
  expect(leakedSecrets(stderr, [...SECRETS, ...secrets])).toEqual([]);
  const lines = logLines(stderr);
  expect(lines).toHaveLength(1);
  return lines[0];
}

describe("a working configuration", () => {
  it("is checked before serving, logged ok, and leaves no copy", async () => {
    const dir = await freshTmp();
    const server = await startServer(envFor(ana, { TMPDIR: dir }));
    try {
      // Connected means the check passed: it ran before the first answer.
      expect(logLines(server.stderr())).toEqual([
        expect.objectContaining({
          event: "start",
          outcome: "ok",
          durationMs: expect.any(Number),
        }),
      ]);
      expect(await readdir(dir)).toEqual([]);
      const result = await server.client.callTool({
        name: "list_accounts",
        arguments: {},
      });
      expect(result.isError).toBeFalsy();
    } finally {
      await server.close();
    }
  });
});

describe("a configuration the check refuses", () => {
  it("a key Actual doesn't know: auth-failed, pointing at the API key", async () => {
    const line = await failedStart(envFor(ana, { [ENV.apiKey]: unknownKey }), [
      unknownKey,
    ]);
    expect(line).toMatchObject({
      level: "error",
      event: "start",
      outcome: "failed",
      code: "auth-failed",
    });
    expect(line?.message).toContain(ENV.apiKey);
  });

  it("another person's budget: budget-not-found, pointing at the sync id", async () => {
    const line = await failedStart(
      envFor(ana, { [ENV.syncId]: ben.syncId }),
      [],
    );
    expect(line).toMatchObject({ code: "budget-not-found" });
    expect(line?.message).toContain(ENV.syncId);
  });

  it("an encrypted budget without its password: encryption-failed", async () => {
    const env = envFor(ben);
    delete env[ENV.encryptionPassword];
    const line = await failedStart(env, []);
    expect(line).toMatchObject({ code: "encryption-failed" });
    expect(line?.message).toContain(ENV.encryptionPassword);
  });

  it("an encrypted budget with a wrong password: encryption-failed", async () => {
    const wrong = "an-invented-wrong-password";
    const line = await failedStart(
      envFor(ben, { [ENV.encryptionPassword]: wrong }),
      [wrong],
    );
    expect(line).toMatchObject({ code: "encryption-failed" });
  });

  it("a server that refuses connections: network-failure, pointing at the URL", async () => {
    const line = await failedStart(
      envFor(ana, { [ENV.serverUrl]: "http://127.0.0.1:1" }),
      [],
    );
    expect(line).toMatchObject({ code: "network-failure" });
    expect(line?.message).toContain(ENV.serverUrl);
  });
});

describe("a server that never answers", () => {
  const sockets: Socket[] = [];
  let silent: Server;

  afterAll(async () => {
    for (const socket of sockets) socket.destroy();
    await new Promise((resolve) => silent?.close(resolve));
  });

  it(
    "times out, says so, and exits while the open is still waiting",
    async () => {
      // Accepts the connection and never writes a byte.
      silent = createServer((socket) => sockets.push(socket));
      await new Promise<void>((resolve) =>
        silent.listen(0, "127.0.0.1", resolve),
      );
      const address = silent.address();
      if (address === null || typeof address === "string")
        throw new Error("no port");
      const line = await failedStart(
        envFor(ana, { [ENV.serverUrl]: `http://127.0.0.1:${address.port}` }),
        [],
      );
      expect(line).toMatchObject({ code: "timeout" });
      expect(line?.message).toContain(ENV.serverUrl);
      expect(line?.durationMs).toBeGreaterThanOrEqual(CHECK_TIMEOUT_MS - 50);
    },
    CHECK_TIMEOUT_MS + 20_000,
  );
});

describe("stopped during the check", () => {
  it("by SIGTERM, it removes the check's copy before exiting", async () => {
    const dir = await freshTmp();
    const child = spawnServer(envFor(ben, { TMPDIR: dir }));
    const exited = new Promise<number | null>((resolve) =>
      child.on("close", (code) => resolve(code)),
    );
    let seen = false;
    for (let tries = 0; tries < 5000 && !seen; tries += 1) {
      seen = (await readdir(dir)).some((name) => name.startsWith(COPY_PREFIX));
      if (!seen) await sleep(1);
    }
    expect(seen).toBe(true);
    child.kill("SIGTERM");
    expect(await exited).toBe(0);
    expect(await readdir(dir)).toEqual([]);
  });
});
