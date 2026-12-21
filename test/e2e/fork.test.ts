// The fork of a worker, with real processes (src/principals/fork.ts):
// its stderr comes back only as a count of lines; its stdout goes
// nowhere; a send the channel queues behind a backlog is not reported
// lost; and the channel holds the main process only while asked to.
// The children are small scripts, written per test.

import { spawn } from "node:child_process";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, it } from "vitest";
import { forkWorker } from "../../src/principals/fork.js";
import type { ToWorker } from "../../src/principals/protocol.js";
import { context } from "./helpers.js";

const FORK_JS = pathToFileURL(
  join(dirname(context().serverEntry), "principals", "fork.js"),
).href;

const LINE =
  "Failed to write to /tmp/actual-budget-mcp-x/budget/metadata.json. Attempted 1 times.";

async function script(name: string, text: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "e2e-fork-"));
  const path = join(dir, name);
  await writeFile(path, text);
  return path;
}

/** Runs a main process of its own, which forks `child`; returns its stdout and exit. */
async function mainProcess(
  child: string,
  body: string,
): Promise<{ stdout: string; code: number | null; ms: number }> {
  const main = await script(
    "main.mjs",
    `import { forkWorker } from ${JSON.stringify(FORK_JS)};
const handle = forkWorker(${JSON.stringify(child)}, { PATH: process.env.PATH });
${body}
`,
  );
  const started = Date.now();
  const proc = spawn(process.execPath, [main], {
    stdio: ["ignore", "pipe", "inherit"],
  });
  let stdout = "";
  proc.stdout.on("data", (chunk) => {
    stdout += chunk;
  });
  // One that never ends fails the test instead of hanging it.
  const deadline = setTimeout(() => proc.kill("SIGKILL"), 8000);
  const code = await new Promise<number | null>((resolve) =>
    proc.on("close", resolve),
  );
  clearTimeout(deadline);
  return { stdout, code, ms: Date.now() - started };
}

// Inherited instead of piped, the text would go to this process's
// stderr and no count would come back.
it("brings a worker's stderr back as a count of lines, without its text", async () => {
  const path = await script(
    "noisy.mjs",
    `process.stderr.write(${JSON.stringify(`${LINE}\n${LINE}\n`)}, () => process.exit(0));\n`,
  );
  const handle = forkWorker(path, { PATH: process.env.PATH });
  const counted: number[] = [];
  handle.onOutput((lines) => counted.push(lines));
  await new Promise<void>((resolve) => handle.onExit(resolve));
  expect(counted.reduce((a, b) => a + b, 0)).toBe(2);
});

// Over stdio, the main process's stdout is the MCP channel.
it("sends a worker's stdout nowhere, not to the main process's stdout", async () => {
  const child = await script(
    "loud.mjs",
    `process.stdout.write("not for the MCP channel\\n", () => process.exit(0));\n`,
  );
  const { stdout, code } = await mainProcess(
    child,
    "handle.onExit(() => process.exit(0));",
  );
  expect(code).toBe(0);
  expect(stdout).toBe("");
});

// Node's child.send returns false once the channel's queue is long,
// with the message still queued: every one of these arrives.
it("reports a send queued behind a backlog as sent, and it arrives", async () => {
  const COUNT = 40;
  const path = await script(
    "slow.mjs",
    `let seen = 0;
process.on("message", () => {
  seen += 1;
  if (seen === ${COUNT}) process.send({ seen }, () => process.exit(0));
});
`,
  );
  const handle = forkWorker(path, { PATH: process.env.PATH });
  const big = "x".repeat(512 * 1024);
  const answers: unknown[] = [];
  handle.onMessage((message) => answers.push(message));
  handle.hold(true);
  const results: boolean[] = [];
  for (let i = 0; i < COUNT; i += 1) {
    // Not a valid message for a worker: the script only counts them.
    results.push(handle.send({ type: big } as unknown as ToWorker));
  }
  await new Promise<void>((resolve) => handle.onExit(resolve));
  expect(results.every((sent) => sent)).toBe(true);
  expect(answers).toEqual([{ seen: COUNT }]);
});

it("holds the main process open only while asked to", async () => {
  // A worker that stays until its main process goes.
  const child = await script(
    "stays.mjs",
    `setInterval(() => undefined, 1000);
process.on("disconnect", () => process.exit(0));
`,
  );
  // Whatever happens, the worker goes when this main process does.
  const released = await mainProcess(child, "handle.hold(false);");
  expect(released.code).toBe(0);
  expect(released.ms).toBeLessThan(5000);
  const held = await mainProcess(
    child,
    `handle.hold(true);
setTimeout(() => { handle.hold(false); console.log("held"); }, 1500).unref();`,
  );
  expect(held.stdout).toBe("held\n");
  expect(held.ms).toBeGreaterThanOrEqual(1500);
});
