// A budget's copy is removed only once the library's writes into it are
// done. A write of `metadata.json` is made slow here (Actual's
// `savePrefs` writes it through `atomicWriteFile`: a temporary file
// beside it, then a rename; @actual-app/api 26.12.0, dist/index.js), so
// a write still under way at close would fail against a removed copy,
// and the library would retry it and print its path (`Failed to write
// to ...`). The adapter must wait for its own writes instead.

import { promises as fsPromises } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createLocalBudgetSource } from "../../src/actual/index.js";
import { connectionFor, context, entries, tempRoot } from "./helpers.js";

const { ana } = context();
const DELAY_MS = 1500;

const printed: string[] = [];
const writes: { path: string; outcome?: "ok" | "failed" }[] = [];
const restore: (() => void)[] = [];

beforeAll(() => {
  const writeFile = fsPromises.writeFile;
  fsPromises.writeFile = (async (...args: Parameters<typeof writeFile>) => {
    const path = String(args[0]);
    // Only the write that sets lastScheduleRun, which the adapter starts
    // from the sync's start event without the download waiting for it
    // (src/actual/local.ts): slowing the download's own writes would
    // only make the download slower.
    // Later writes save the whole prefs, so they carry it too: only the
    // first is that one.
    if (
      writes.length > 0 ||
      !path.includes("metadata.json") ||
      !String(args[1]).includes("lastScheduleRun")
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
  const reader = await createLocalBudgetSource(connectionFor(ana), {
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
