// A write Actual's library starts and nobody awaits can't outlive the
// person's copy, nor kill their worker (decision 0010). User A's budget
// was renamed after its upload, so each download's sync brings a
// `prefs` message, and the library writes the new name to the copy's
// `metadata.json` without awaiting it. A hook loaded into the worker
// (test/harness/slow-rename-write.mjs) holds that write until told, so it is
// still under way when the read is over.

import { mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { expect, it, vi } from "vitest";
import { COPY_PREFIX, sweepStaleCopies } from "../../src/actual/copies.js";
import { type LogEntry, withPrincipal } from "../../src/log/index.js";
import { forkWorker } from "../../src/principals/fork.js";
import { createWorkerSource } from "../../src/principals/worker-source.js";
import { budgetAccess } from "../../src/tools/index.js";
import { USER_A } from "../seed/budgets.js";
import { context } from "./helpers.js";

const { userA, serverUrl } = context();
const WORKER_ENTRY = join(dirname(context().serverEntry), "worker.js");
const HOOK = fileURLToPath(
  new URL("../harness/slow-rename-write.mjs", import.meta.url),
);

it("is still under way at the end of the read, and changes nothing after it", async () => {
  const marks = await mkdtemp(join(tmpdir(), "e2e-marks-"));
  await writeFile(join(marks, "events"), "");
  const tempRoot = await mkdtemp(join(tmpdir(), "e2e-late-"));
  const logged: LogEntry[] = [];
  const source = createWorkerSource({
    spawn: () =>
      forkWorker(WORKER_ENTRY, {
        PATH: process.env.PATH,
        NODE_ENV: "production",
        NODE_OPTIONS: `--import ${HOOK}`,
        SLOW_WRITE_MARKS: marks,
        SLOW_WRITE_NAME: USER_A.renamedAfterUpload,
      }),
    spec: () => ({
      serverUrl,
      syncId: userA.syncId,
      apiKey: { value: userA.apiKey },
      tempRoot,
    }),
    requestTimeoutMs: 120_000,
    sweep: () => sweepStaleCopies(tempRoot),
    log: withPrincipal({ write: (entry) => logged.push(entry) }, "user-a"),
  });
  const events = async () =>
    (await readFile(join(marks, "events"), "utf8")).split("\n").filter(Boolean);
  const problems = () => logged.filter((entry) => entry.code !== undefined);
  try {
    await budgetAccess(source)
      .read(async (budget) => {
        await budget.accounts();
        // The read ends only once the write is under way, however long
        // the library takes to get to it.
        await vi.waitFor(
          async () => expect(await events()).toEqual(["started"]),
          { timeout: 60_000, interval: 20 },
        );
      })
      .catch((error: unknown) => {
        // Say what the worker's side said of it.
        throw new Error(`The read failed. Log: ${JSON.stringify(logged)}`, {
          cause: error,
        });
      });
    // It had not ended with the read.
    expect(await events()).toEqual(["started"]);
    // Let go now, it would end at once if its worker still ran.
    await writeFile(join(marks, "release"), "");
    // Longer than the library's first retries.
    await sleep(4000);
    expect(await events()).toEqual(["started"]);
    expect(
      (await readdir(tempRoot)).filter((name) => name.startsWith(COPY_PREFIX)),
    ).toEqual([]);
    // No text from the library, and no worker that died of it.
    expect(problems()).toEqual([]);
  } finally {
    await source.stop();
  }
}, 240_000);
