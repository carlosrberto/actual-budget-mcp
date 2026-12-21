// A budget's local copy never outlives the server: stopped by a signal
// in the middle of a read, the server removes it before it exits; and
// a copy a killed run left (SIGKILL can't be handled) is removed by the
// next start. Each server gets its own empty TMPDIR to watch. Where the
// test must act while the read is certainly under way, Actual's
// download is held by a proxy (test/harness/hold-proxy.ts).

import { mkdtemp, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { COPY_PREFIX } from "../../src/actual/copies.js";
import { ENV } from "../../src/config.js";
import {
  DOWNLOAD_PATH,
  type HoldProxy,
  startHoldProxy,
} from "../harness/hold-proxy.js";
import { context } from "./helpers.js";
import { envFor, logLines, type RunningServer, startServer } from "./mcp.js";

const { ana, ben } = context();

async function freshTmp(): Promise<string> {
  return mkdtemp(join(tmpdir(), "e2e-stop-"));
}

// Every server here reaches Actual through one proxy, which passes
// everything through except a download a test holds.
let proxy: HoldProxy;

beforeAll(async () => {
  proxy = await startHoldProxy(context().serverUrl);
});

afterAll(async () => {
  await proxy.close();
});

/** A person's environment, through the proxy, with its own TMPDIR. */
function viaProxy(person: typeof ana, dir: string) {
  return envFor(person, { TMPDIR: dir, [ENV.serverUrl]: proxy.url });
}

/**
 * Starts a read that can't finish: Actual's download is held by the
 * proxy, so the copy exists for as long as the test needs. Returns the
 * copy's name once the held request has arrived.
 */
async function heldRead(server: RunningServer, dir: string): Promise<string> {
  const { held } = proxy.holdNext(DOWNLOAD_PATH);
  server.client
    .callTool({ name: "list_accounts", arguments: {} })
    .catch(() => undefined);
  await held;
  const copies = (await readdir(dir)).filter((name) =>
    name.startsWith(COPY_PREFIX),
  );
  expect(copies).toHaveLength(1);
  return copies[0] ?? "";
}

describe("stopped in the middle of a read", () => {
  it.each([
    ["SIGTERM", ana],
    ["SIGINT", ana],
    ["SIGTERM", ben],
  ] as const)(
    "by %s, it removes the copy before exiting",
    async (signal, person) => {
      const dir = await freshTmp();
      const server = await startServer(viaProxy(person, dir));
      await heldRead(server, dir);
      server.child.kill(signal);
      expect(await server.exited).toBe(0);
      proxy.release();
      expect(await readdir(dir)).toEqual([]);
      // The exit is one synchronous tick after the copy is removed, so
      // Actual's library had no chance to write it again.
      await sleep(1500);
      expect(await readdir(dir)).toEqual([]);
      expect(logLines(server.stderr())).toContainEqual(
        expect.objectContaining({ event: "stop" }),
      );
      expect(server.stdoutProblems()).toEqual([]);
    },
  );

  it("by its stdin closing, it finishes the read, removes the copy and exits", async () => {
    const dir = await freshTmp();
    const server = await startServer(viaProxy(ana, dir));
    await heldRead(server, dir);
    server.child.stdin?.end();
    // The read was under way when stdin closed; now let it finish.
    proxy.release();
    expect(await server.exited).toBe(0);
    expect(await readdir(dir)).toEqual([]);
  });
});

describe("killed in the middle of a read", () => {
  it("leaves its copy, which the next start removes", async () => {
    const dir = await freshTmp();
    const killed = await startServer(viaProxy(ana, dir));
    const copy = await heldRead(killed, dir);
    killed.child.kill("SIGKILL");
    expect(await killed.exited).toBeNull();
    proxy.release();
    // SIGKILL can't be handled: the copy is still there.
    expect(await readdir(dir)).toEqual([copy]);

    const next = await startServer(viaProxy(ana, dir));
    try {
      expect(await readdir(dir)).toEqual([]);
      expect(logLines(next.stderr())).toContainEqual(
        expect.objectContaining({ event: "sweep", count: 1 }),
      );
      // And it serves as usual.
      const result = await next.client.callTool({
        name: "list_accounts",
        arguments: {},
      });
      expect(result.isError).toBeFalsy();
    } finally {
      await next.close();
    }
    expect(await readdir(dir)).toEqual([]);
  });

  it("leaves another running server's copy alone", async () => {
    const dir = await freshTmp();
    const reading = await startServer(viaProxy(ana, dir));
    const copy = await heldRead(reading, dir);
    // Stop the read where it is, without ending the process.
    reading.child.kill("SIGSTOP");
    try {
      const next = await startServer(viaProxy(ben, dir));
      await next.close();
      expect(await readdir(dir)).toContain(copy);
      expect(logLines(next.stderr())).not.toContainEqual(
        expect.objectContaining({ event: "sweep" }),
      );
    } finally {
      reading.child.kill("SIGCONT");
      reading.child.kill("SIGTERM");
      await reading.exited;
      proxy.release();
    }
    expect(await readdir(dir)).toEqual([]);
  });
});
