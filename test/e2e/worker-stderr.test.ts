// A worker's stderr never reaches the main process's stderr as text: the
// fork pipes it, and the main process hears only how many lines came
// (src/principals/fork.ts). Here a real forked process writes the kind
// of line Actual's library writes, a path in it, and exits.

import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { forkWorker } from "../../src/principals/fork.js";

const LINE =
  "Failed to write to /tmp/actual-budget-mcp-x/budget/metadata.json. Attempted 1 times.";

// Inherited instead of piped, the text would go to this process's
// stderr and no count would come back.
it("comes back as a count of lines, without its text", async () => {
  const dir = await mkdtemp(join(tmpdir(), "e2e-stderr-"));
  const script = join(dir, "noisy.mjs");
  await writeFile(
    script,
    `process.stderr.write(${JSON.stringify(`${LINE}\n${LINE}\n`)}, () => process.exit(0));\n`,
  );
  const handle = forkWorker(script, { PATH: process.env.PATH });
  const counted: number[] = [];
  handle.onOutput((lines) => counted.push(lines));
  await new Promise<void>((resolve) => handle.onExit(resolve));
  expect(counted.reduce((a, b) => a + b, 0)).toBe(2);
});
