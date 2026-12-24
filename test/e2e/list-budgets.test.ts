// Which budgets a key opens, asked of the real Actual by real workers, as
// the page where people enroll does: each key its own budgets and no
// other's, and a key the server refuses is never "no budgets".

import { randomBytes } from "node:crypto";
import { readdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { COPY_PREFIX, sweepStaleCopies } from "../../src/actual/copies.js";
import type { LogEntry } from "../../src/log/index.js";
import {
  type BudgetLister,
  createBudgetLister,
} from "../../src/principals/budget-lister.js";
import { forkWorker } from "../../src/principals/fork.js";
import type { SeededPerson } from "../global-setup.js";
import {
  createApiKey,
  readStoredBudget,
  revokeApiKey,
} from "../harness/actual-server.js";
import { actualContainer } from "../harness/container.js";
import { startHoldProxy } from "../harness/hold-proxy.js";
import { context, heldDuring, tempRoot } from "./helpers.js";
import { freePort } from "./http.js";

const { userA, userB, serverUrl, serverEntry, session } = context();

let root: string;
let lister: BudgetLister;
const logged: LogEntry[] = [];

beforeAll(async () => {
  root = await tempRoot();
  lister = createBudgetLister({
    spawn: () =>
      forkWorker(join(dirname(serverEntry), "worker.js"), process.env),
    tempRoot: root,
    timeoutMs: 60_000,
    sweep: () => sweepStaleCopies(root),
  });
});
afterAll(() => lister.stop());

const list = (key: string, url = serverUrl) =>
  lister.list(
    { serverUrl: url, apiKey: { value: key } },
    { write: (entry) => logged.push(entry) },
  );

const keyFor = (name: string, ...people: SeededPerson[]) =>
  createApiKey(
    serverUrl,
    session,
    name,
    people.map(({ cloudFileId }) => cloudFileId),
  );

it("lists the one budget of a key, with its name, and writes nothing", async () => {
  const stored = () =>
    readStoredBudget(actualContainer(), userA.syncId, userA.cloudFileId);
  const before = await stored();
  expect(await list(userA.apiKey)).toEqual([
    { syncId: userA.syncId, name: expect.any(String), encrypted: false },
  ]);
  expect(await stored()).toEqual(before);
  const left = await readdir(root);
  expect(left.filter((name) => name.startsWith(COPY_PREFIX))).toEqual([]);
});

it("lists both of a key for two, and says which is encrypted", async () => {
  const budgets = await list(await keyFor("two budgets", userA, userB));
  const encrypted = budgets.map((budget) => [budget.syncId, budget.encrypted]);
  expect(Object.fromEntries(encrypted)).toEqual({
    [userA.syncId]: false,
    [userB.syncId]: true,
  });
  expect(new Set(budgets.map(({ name }) => name)).size).toBe(2);
});

it("refuses a key the server never made", async () => {
  const key = `actual_${randomBytes(32).toString("base64url")}`;
  await expect(list(key)).rejects.toMatchObject({ code: "auth-failed" });
});

it("refuses a key that was revoked", async () => {
  const key = await keyFor("to revoke", userA);
  expect(await list(key)).toHaveLength(1);
  await revokeApiKey(serverUrl, session, "to revoke");
  await expect(list(key)).rejects.toMatchObject({ code: "auth-failed" });
});

it("says that the server is away, not that the key is wrong", async () => {
  const away = `http://127.0.0.1:${await freePort()}`;
  await expect(list(userA.apiKey, away)).rejects.toMatchObject({
    code: "network-failure",
  });
});

it("says that the list couldn't be had, not that it is empty", async () => {
  const proxy = await startHoldProxy(serverUrl);
  try {
    const { held } = proxy.holdNext("/sync/list-user-files");
    const listing = list(userA.apiKey, proxy.url);
    await heldDuring(held, listing);
    proxy.refuse();
    await expect(listing).rejects.toMatchObject({ code: "network-failure" });
  } finally {
    await proxy.close();
  }
});

it("refuses what isn't an API key, without asking", async () => {
  await expect(list("a password")).rejects.toMatchObject({
    code: "invalid-connection",
  });
  expect(JSON.stringify(logged)).not.toContain(userA.apiKey);
});
