// The check at start, against the real Actual: the server opens the
// person's budget once before it serves. A wrong key, sync id or
// encryption password, or a server it can't reach, stops it with exit
// code 1, nothing on stdout, and one log line naming the variable to
// check, never a value; and its budget copy is gone. Each server gets
// its own empty TMPDIR to watch.

import { randomBytes } from "node:crypto";
import { mkdtemp, readdir } from "node:fs/promises";
import { createServer as createHttpServer } from "node:http";
import { createServer, type Server, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { afterAll, describe, expect, it } from "vitest";
import { COPY_PREFIX } from "../../src/actual/copies.js";
import { ENV } from "../../src/config.js";
import { context } from "./helpers.js";
import {
  envFor,
  leakedSecrets,
  logLines,
  runToExit,
  spawnServer,
  startServer,
} from "./mcp.js";

const { userA, userB } = context();
const SECRETS = [userA.apiKey, userB.apiKey, userB.encryptionPassword ?? ""];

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
  const lines = serverLines(stderr);
  expect(lines).toHaveLength(1);
  return lines[0];
}

/** The log without the worker's start and stop lines (phase 4), which every run has. */
function serverLines(stderr: string) {
  return logLines(stderr).filter((line) => line.event !== "worker");
}

describe("a working configuration", () => {
  it("is checked before serving, logged ok, and leaves no copy", async () => {
    const dir = await freshTmp();
    const server = await startServer(envFor(userA, { TMPDIR: dir }));
    try {
      // Connected means the check passed: it ran before the first answer.
      expect(serverLines(server.stderr())).toEqual([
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
    const line = await failedStart(
      envFor(userA, { [ENV.apiKey]: unknownKey }),
      [unknownKey],
    );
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
      envFor(userA, { [ENV.syncId]: userB.syncId }),
      [],
    );
    expect(line).toMatchObject({ code: "budget-not-found" });
    expect(line?.message).toContain(ENV.syncId);
  });

  it("an encrypted budget without its password: encryption-failed", async () => {
    const env = envFor(userB);
    delete env[ENV.encryptionPassword];
    const line = await failedStart(env, []);
    expect(line).toMatchObject({ code: "encryption-failed" });
    expect(line?.message).toContain(ENV.encryptionPassword);
  });

  it("an encrypted budget with a wrong password: encryption-failed", async () => {
    const wrong = "an-invented-wrong-password";
    const line = await failedStart(
      envFor(userB, { [ENV.encryptionPassword]: wrong }),
      [wrong],
    );
    expect(line).toMatchObject({ code: "encryption-failed" });
  });

  it("a server that refuses connections: network-failure, pointing at the URL", async () => {
    const line = await failedStart(
      envFor(userA, { [ENV.serverUrl]: "http://127.0.0.1:1" }),
      [],
    );
    expect(line).toMatchObject({ code: "network-failure" });
    expect(line?.message).toContain(ENV.serverUrl);
  });
});

/** A local server that accepts connections; resolves with its URL. */
async function listening(server: Server): Promise<string> {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address === null || typeof address === "string")
    throw new Error("no port");
  return `http://127.0.0.1:${address.port}`;
}

describe("a server that never answers", () => {
  const sockets: Socket[] = [];
  // Accepts the connection and never writes a byte.
  const silent = createServer((socket) => sockets.push(socket));

  afterAll(async () => {
    for (const socket of sockets) socket.destroy();
    await new Promise((resolve) => silent.close(resolve));
  });

  it("times out at ACTUAL_START_TIMEOUT_SECONDS, says so, and exits while the open still waits", async () => {
    const url = await listening(silent);
    const line = await failedStart(
      envFor(userA, {
        [ENV.serverUrl]: url,
        [ENV.startTimeout]: "3",
      }),
      [],
    );
    expect(line).toMatchObject({ code: "timeout" });
    expect(line?.message).toContain(ENV.serverUrl);
    expect(line?.message).toContain(ENV.startTimeout);
    expect(line?.durationMs).toBeGreaterThanOrEqual(2950);
    // By the limit set, not by another. That it exited at all shows that
    // the exit doesn't wait for the open, which here never ends.
    expect(line?.durationMs).toBeLessThan(30_000);
  });
});

describe("a server refusing this address for its rate limit", () => {
  // Answers every request as Actual's server does past 500 a minute
  // (express-rate-limit with standard headers, sync-server 26.12.0).
  const limited = createHttpServer((_request, response) => {
    response.writeHead(429, {
      "Content-Type": "text/plain",
      "Retry-After": "32",
      "RateLimit-Policy": "500;w=60",
    });
    response.end("Too many requests, please try again later.");
  });

  afterAll(async () => {
    await new Promise((resolve) => limited.close(resolve));
  });

  it("is rate-limited, says how long to wait, and doesn't blame the URL", async () => {
    const url = await listening(limited as unknown as Server);
    const line = await failedStart(envFor(userA, { [ENV.serverUrl]: url }), []);
    expect(line).toMatchObject({ code: "rate-limited" });
    expect(line?.message).toContain("32 seconds");
    expect(line?.message).toContain("not the problem");
  });
});

describe("stopped during the check", () => {
  it("by SIGTERM, it removes the check's copy before exiting", async () => {
    const dir = await freshTmp();
    const child = spawnServer(envFor(userB, { TMPDIR: dir }));
    const exited = new Promise<number | null>((resolve) =>
      child.on("close", (code) => resolve(code)),
    );
    let seen = false;
    // Until it is seen, or the server ends without it.
    while (!seen && child.exitCode === null) {
      seen = (await readdir(dir)).some((name) => name.startsWith(COPY_PREFIX));
      if (!seen) await sleep(1);
    }
    expect(seen).toBe(true);
    child.kill("SIGTERM");
    expect(await exited).toBe(0);
    expect(await readdir(dir)).toEqual([]);
    // Nothing of the process ran after the copy went, so nothing could
    // make it again: still empty well after the exit.
    await sleep(1500);
    expect(await readdir(dir)).toEqual([]);
  });
});
