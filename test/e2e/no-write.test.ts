// Opening, reading and closing a budget writes nothing back to the
// server (decision 0004), though user A's budget has a schedule due today
// that posts automatically, which Actual's library would post after
// its first sync. Also: what the adapter leaves behind in the process
// and on disk, and that the library stays silent on stdout.

import { setTimeout as sleep } from "node:timers/promises";
import * as api from "@actual-app/api";
import { afterAll, beforeAll, expect, it } from "vitest";
import {
  type BudgetReader,
  createLocalBudgetSource,
} from "../../src/actual/index.js";
import {
  readStoredBudget,
  type StoredBudget,
} from "../harness/actual-server.js";
import { actualContainer } from "../harness/container.js";
import { today } from "../seed/apply.js";
import { USER_A_EXPECTED } from "../seed/budgets.js";
import {
  byName,
  connectionFor,
  context,
  entries,
  libraryHoldsToken,
  tempRoot,
} from "./helpers.js";

const { userA } = context();
const stored = () =>
  readStoredBudget(actualContainer(), userA.syncId, userA.cloudFileId);

let before: StoredBudget;
let root: string;
let reader: BudgetReader;
// What the library printed. A plain array: Vitest may clear a mock's
// calls between tests, and these are made in beforeAll.
const printed: string[] = [];
const restore: (() => void)[] = [];

beforeAll(async () => {
  before = await stored();
  root = await tempRoot();
  // Everything Actual's library could print to stdout while the
  // adapter works.
  const write = process.stdout.write;
  process.stdout.write = ((chunk: unknown) => {
    printed.push(`stdout: ${String(chunk).slice(0, 60)}`);
    return true;
  }) as typeof process.stdout.write;
  restore.push(() => {
    process.stdout.write = write;
  });
  // Replaced, not used, to catch what the library prints.
  const out = console;
  for (const method of ["log", "info", "debug"] as const) {
    const original = out[method];
    out[method] = (...args: unknown[]) => {
      printed.push(`${method}: ${String(args[0]).slice(0, 60)}`);
    };
    restore.push(() => {
      out[method] = original;
    });
  }
  reader = await createLocalBudgetSource(connectionFor(userA), {
    tempRoot: root,
  }).open();
});

afterAll(() => {
  for (const undo of restore) undo();
});

it("keeps a private copy while open, and clears the token from the library", async () => {
  expect(await entries(root)).toHaveLength(1);
  expect(await libraryHoldsToken()).toBe(false);
});

it("doesn't post the due schedule, and reads the same before and after the library settles", async () => {
  const first = byName(await reader.accounts());
  // Longer than the library's delay before a background sync (1 s).
  await sleep(2500);
  const rowsToday = await reader.transactions({ start: today(), end: today() });
  expect(rowsToday.filter((row) => row.amount === -12345)).toEqual([]);
  expect(byName(await reader.accounts())).toEqual(first);
  expect(first).toEqual(USER_A_EXPECTED.accounts);
});

it("leaves the server's copy of the budget as it was, after close", async () => {
  await reader.close();
  await sleep(2500);
  expect(await stored()).toEqual(before);
});

it("closes the budget in the library and removes the copy", async () => {
  await expect(api.getAccounts()).rejects.toBeDefined();
  expect(await entries(root)).toEqual([]);
});

it("printed nothing from Actual's library", () => {
  expect(printed).toEqual([]);
});
