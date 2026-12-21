// A budget's local copy never outlives the server: stopped by a signal
// in the middle of a read, the server removes it before it exits; and
// a copy a killed run left (SIGKILL can't be handled) is removed by the
// next start. Each server gets its own empty TMPDIR to watch.

import { mkdtemp, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { describe, expect, it } from "vitest";
import { COPY_PREFIX } from "../../src/actual/copies.js";
import { context } from "./helpers.js";
import { envFor, logLines, type RunningServer, startServer } from "./mcp.js";

const { ana, ben } = context();

async function freshTmp(): Promise<string> {
  return mkdtemp(join(tmpdir(), "e2e-stop-"));
}

/** Waits until a budget copy is in `dir`, i.e. a read is under way. */
async function copyAppears(dir: string): Promise<string> {
  for (let tries = 0; tries < 5000; tries += 1) {
    const copy = (await readdir(dir)).find((name) =>
      name.startsWith(COPY_PREFIX),
    );
    if (copy !== undefined) return copy;
    await sleep(1);
  }
  throw new Error("no budget copy appeared");
}

/** Starts a read and returns once its copy exists; the call is left running. */
async function midRead(server: RunningServer, dir: string): Promise<string> {
  server.client
    .callTool({ name: "list_accounts", arguments: {} })
    .catch(() => undefined);
  return copyAppears(dir);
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
      const server = await startServer(envFor(person, { TMPDIR: dir }));
      await midRead(server, dir);
      server.child.kill(signal);
      expect(await server.exited).toBe(0);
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
    const server = await startServer(envFor(ana, { TMPDIR: dir }));
    await midRead(server, dir);
    server.child.stdin?.end();
    expect(await server.exited).toBe(0);
    expect(await readdir(dir)).toEqual([]);
  });
});

describe("killed in the middle of a read", () => {
  it("leaves its copy, which the next start removes", async () => {
    const dir = await freshTmp();
    const killed = await startServer(envFor(ana, { TMPDIR: dir }));
    const copy = await midRead(killed, dir);
    killed.child.kill("SIGKILL");
    expect(await killed.exited).toBeNull();
    // SIGKILL can't be handled: the copy is still there.
    expect(await readdir(dir)).toEqual([copy]);

    const next = await startServer(envFor(ana, { TMPDIR: dir }));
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
    const reading = await startServer(envFor(ana, { TMPDIR: dir }));
    const copy = await midRead(reading, dir);
    // Stop the read where it is, without ending the process.
    reading.child.kill("SIGSTOP");
    try {
      const next = await startServer(envFor(ben, { TMPDIR: dir }));
      await next.close();
      expect(await readdir(dir)).toContain(copy);
      expect(logLines(next.stderr())).not.toContainEqual(
        expect.objectContaining({ event: "sweep" }),
      );
    } finally {
      reading.child.kill("SIGCONT");
      reading.child.kill("SIGTERM");
      await reading.exited;
    }
    expect(await readdir(dir)).toEqual([]);
  });
});
