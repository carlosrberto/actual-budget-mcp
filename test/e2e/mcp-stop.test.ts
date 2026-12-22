// A budget's local copy never outlives the server: stopped by a signal
// in the middle of a read, the server stops the person's worker, which
// removes it, before it exits; a killed worker's copy is swept by the
// server at once; a killed server's worker removes its own; and a copy
// a run killed whole left (SIGKILL can't be handled) is removed by the
// next start. Each server gets its own empty TMPDIR to watch. Where the
// test must act while the read is certainly under way, Actual's
// download is held by a proxy (test/harness/hold-proxy.ts).

import { execFileSync } from "node:child_process";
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
import { context, heldDuring } from "./helpers.js";
import { envFor, logLines, type RunningServer, startServer } from "./mcp.js";

const { userA, userB } = context();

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
function viaProxy(person: typeof userA, dir: string) {
  return envFor(person, { TMPDIR: dir, [ENV.serverUrl]: proxy.url });
}

/** The server's worker processes, by pid (`pgrep -P`, on macOS and Linux). */
function workerPids(server: RunningServer): number[] {
  try {
    return execFileSync("pgrep", ["-P", String(server.child.pid)], {
      encoding: "utf8",
    })
      .split("\n")
      .filter((line) => line.trim() !== "")
      .map(Number);
  } catch {
    // pgrep exits 1 when there is none.
    return [];
  }
}

/** The server's one worker, while a read is held; none fails the test. */
function workerOf(server: RunningServer): number {
  const pids = workerPids(server);
  expect(pids).toHaveLength(1);
  const [pid] = pids;
  if (pid === undefined) throw new Error("the server has no worker");
  return pid;
}

function running(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** Resolves once a process is gone. */
async function gone(pid: number): Promise<void> {
  for (;;) {
    try {
      process.kill(pid, 0);
    } catch {
      return;
    }
    await sleep(20);
  }
}

/**
 * Starts a read that can't finish: Actual's download is held by the
 * proxy, so the copy exists for as long as the test needs. Returns the
 * copy's name once the held request has arrived.
 */
async function heldRead(server: RunningServer, dir: string): Promise<string> {
  const { held } = proxy.holdNext(DOWNLOAD_PATH);
  await heldDuring(
    held,
    server.client.callTool({ name: "list_accounts", arguments: {} }),
  );
  const copies = (await readdir(dir)).filter((name) =>
    name.startsWith(COPY_PREFIX),
  );
  expect(copies).toHaveLength(1);
  return copies[0] ?? "";
}

describe("stopped in the middle of a read", () => {
  it.each([
    ["SIGTERM", userA],
    ["SIGINT", userA],
    ["SIGTERM", userB],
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

  it("by SIGHUP to it and its worker at once, as a closed terminal sends it, each ends cleanly", async () => {
    const dir = await freshTmp();
    const server = await startServer(viaProxy(userA, dir));
    await heldRead(server, dir);
    const worker = workerOf(server);
    process.kill(worker, "SIGHUP");
    server.child.kill("SIGHUP");
    expect(await server.exited).toBe(0);
    proxy.release();
    expect(running(worker)).toBe(false);
    expect(await readdir(dir)).toEqual([]);
    // The worker removed its own copy: nothing was left to sweep.
    expect(logLines(server.stderr())).not.toContainEqual(
      expect.objectContaining({ event: "sweep" }),
    );
  });

  it("by SIGTERM with its worker stuck, it kills the worker and sweeps the copy before exiting", async () => {
    const dir = await freshTmp();
    const server = await startServer(viaProxy(userA, dir));
    await heldRead(server, dir);
    const worker = workerOf(server);
    // Stopped, the worker can act neither on SIGTERM nor on its parent
    // going away: only the server's own stop can end it.
    process.kill(worker, "SIGSTOP");
    try {
      server.child.kill("SIGTERM");
      expect(await server.exited).toBe(0);
      expect(running(worker)).toBe(false);
      expect(await readdir(dir)).toEqual([]);
    } finally {
      if (running(worker)) process.kill(worker, "SIGKILL");
      proxy.release();
    }
  });

  it("by its stdin closing, it finishes the read, removes the copy and exits", async () => {
    const dir = await freshTmp();
    const server = await startServer(viaProxy(userA, dir));
    await heldRead(server, dir);
    server.child.stdin?.end();
    // The read was under way when stdin closed; now let it finish.
    proxy.release();
    expect(await server.exited).toBe(0);
    expect(await readdir(dir)).toEqual([]);
  });
});

describe("killed in the middle of a read", () => {
  it("the worker: that read fails, its copy is swept at once, and the next read starts a new worker", async () => {
    const dir = await freshTmp();
    const server = await startServer(viaProxy(userA, dir));
    try {
      const { held } = proxy.holdNext(DOWNLOAD_PATH);
      const reading = server.client.callTool({
        name: "list_accounts",
        arguments: {},
      });
      await heldDuring(held, reading);
      const worker = workerOf(server);
      expect(
        (await readdir(dir)).filter((n) => n.startsWith(COPY_PREFIX)),
      ).toHaveLength(1);
      process.kill(worker, "SIGKILL");
      const result = await reading;
      proxy.release();
      expect(result.isError).toBe(true);
      expect(JSON.stringify(result.content)).toContain("worker-failed");
      // Swept before the failure was answered.
      expect(await readdir(dir)).toEqual([]);
      expect(logLines(server.stderr())).toContainEqual(
        expect.objectContaining({ event: "sweep", count: 1 }),
      );
      const next = await server.client.callTool({
        name: "list_accounts",
        arguments: {},
      });
      expect(next.isError).toBeFalsy();
      // The new read had its own worker, gone with its answer.
      expect(workerPids(server)).toEqual([]);
    } finally {
      await server.close();
    }
    expect(await readdir(dir)).toEqual([]);
  });

  it("the server: its worker removes the copy and exits by itself", async () => {
    const dir = await freshTmp();
    const killed = await startServer(viaProxy(userA, dir));
    await heldRead(killed, dir);
    const worker = workerOf(killed);
    killed.child.kill("SIGKILL");
    expect(await killed.exited).toBeNull();
    await gone(worker);
    proxy.release();
    expect(await readdir(dir)).toEqual([]);
  });

  it("both: the copy is left, and the next start removes it", async () => {
    const dir = await freshTmp();
    const killed = await startServer(viaProxy(userA, dir));
    const copy = await heldRead(killed, dir);
    const worker = workerOf(killed);
    // Stopped first, so it can't see the server go; then both killed.
    process.kill(worker, "SIGSTOP");
    killed.child.kill("SIGKILL");
    // Then the worker, which, stopped, would never go by itself.
    process.kill(worker, "SIGKILL");
    expect(await killed.exited).toBeNull();
    await gone(worker);
    proxy.release();
    // SIGKILL can't be handled: the copy is still there.
    expect(await readdir(dir)).toEqual([copy]);

    const next = await startServer(viaProxy(userA, dir));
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
    const reading = await startServer(viaProxy(userA, dir));
    const copy = await heldRead(reading, dir);
    // Stop the read where it is, without ending the process.
    reading.child.kill("SIGSTOP");
    try {
      const next = await startServer(viaProxy(userB, dir));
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
