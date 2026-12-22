// A budget's copy is removed only once the library's writes into it are
// done. A write of `metadata.json` is made slow here (Actual's
// `savePrefs` writes it through `atomicWriteFile`: a temporary file
// beside it, then a rename; @actual-app/api 26.12.0, dist/index.js), so
// a write still under way at close would fail against a removed copy,
// and the library would retry it and print its path (`Failed to write
// to ...`). The adapter must wait for its own writes instead.
//
// User B's budget, not user A's: user A's was renamed after its upload, and the
// library's own write of the new name is one no caller can wait for.
// A worker ends with its read for that one
// (workers-late-write.test.ts, decision 0010).

import { promises as fsPromises } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createLocalBudgetSource } from "../../src/actual/index.js";
import { connectionFor, context, entries, tempRoot } from "./helpers.js";

const { userB } = context();
const DELAY_MS = 1500;

const printed: string[] = [];
const writes: { path: string; outcome?: "ok" | "failed" }[] = [];
const restore: (() => void)[] = [];

beforeAll(() => {
  const writeFile = fsPromises.writeFile;
  fsPromises.writeFile = (async (...args: Parameters<typeof writeFile>) => {
    const path = String(args[0]);
    // Only the adapter's own write, its `save-prefs` of
    // lastScheduleRun, which it starts from the sync's start event
    // without the download waiting for it (src/actual/local.ts):
    // slowing the download's own writes would only make the download
    // slower. Every write saves the whole prefs, so the content can't
    // tell them apart; the async stack can: only that one runs through
    // `saveMetadataPrefs`, the `save-prefs` handler (dist/index.js).
    if (
      writes.length > 0 ||
      !path.includes("metadata.json") ||
      !(new Error().stack ?? "").includes("saveMetadataPrefs")
    ) {
      return writeFile(...args);
    }
    const write: { path: string; outcome?: "ok" | "failed" } = { path };
    writes.push(write);
    await sleep(DELAY_MS);
    try {
      await writeFile(...args);
      write.outcome = "ok";
    } catch (error) {
      write.outcome = "failed";
      throw error;
    }
  }) as typeof writeFile;
  restore.push(() => {
    fsPromises.writeFile = writeFile;
  });
  // What the library prints as warnings or errors; replaced, not used.
  const out = console;
  for (const method of ["warn", "error"] as const) {
    const original = out[method];
    out[method] = (...args: unknown[]) => {
      printed.push(`${method}: ${String(args[0]).length} characters`);
    };
    restore.push(() => {
      out[method] = original;
    });
  }
});

afterAll(() => {
  for (const undo of restore) undo();
});

it("waits for the library's writes into the copy before removing it", async () => {
  const root = await tempRoot();
  const reader = await createLocalBudgetSource(connectionFor(userB), {
    tempRoot: root,
  }).open();
  expect(writes.length).toBeGreaterThan(0);
  await reader.close();
  // Every write had finished, and none against a removed copy.
  expect(writes.map((write) => write.outcome ?? "still under way")).toEqual(
    writes.map(() => "ok"),
  );
  expect(await entries(root)).toEqual([]);
  // The library's retries would come within a few seconds.
  await sleep(3000);
  expect(printed).toEqual([]);
  expect(await entries(root)).toEqual([]);
});
