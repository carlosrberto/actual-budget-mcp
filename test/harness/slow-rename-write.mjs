// Loaded into a worker with `--import` (NODE_OPTIONS) by
// test/e2e/workers-late-write.test.ts: slows the one `metadata.json`
// write that Actual's library starts, without awaiting it, when a
// download's sync brings the budget's new name (`_applyMessages`,
// @actual-app/api 26.12.0, dist/index.js), and records in a file when
// it started and how it ended. Library code in the worker writes
// through `fs.promises.writeFile` (`atomicWriteFile`), patched here.

import { appendFileSync, promises as fsPromises } from "node:fs";
import { join } from "node:path";

const marks = process.env.SLOW_WRITE_MARKS;
const name = process.env.SLOW_WRITE_NAME;
const delayMs = Number(process.env.SLOW_WRITE_DELAY_MS ?? "1500");
const writeFile = fsPromises.writeFile;
let slowed = false;

const mark = (what) => appendFileSync(join(marks, "events"), `${what}\n`);

fsPromises.writeFile = async (...args) => {
  const path = String(args[0]);
  if (
    slowed ||
    !path.includes("metadata.json") ||
    !String(args[1]).includes(name)
  ) {
    return writeFile(...args);
  }
  slowed = true;
  mark("started");
  await new Promise((resolve) => setTimeout(resolve, delayMs));
  try {
    await writeFile(...args);
    mark("ok");
  } catch (error) {
    mark("failed");
    throw error;
  }
};
