// What of the server's list is a budget to pick. The asking itself is
// tested against the real Actual (test/e2e/list-budgets.test.ts).

import { expect, it } from "vitest";
import { createBudgetList, listedBudgetOf } from "./list-budgets.js";

const FILE = {
  deleted: 0,
  fileId: "file-a",
  groupId: "sync-a",
  name: "Home",
  encryptKeyId: null,
  hasKey: false,
};

it("is a file that is there and has a sync id", () => {
  expect(listedBudgetOf(FILE)).toEqual([
    { syncId: "sync-a", name: "Home", encrypted: false },
  ]);
  expect(listedBudgetOf({ ...FILE, encryptKeyId: "key-1" })).toEqual([
    { syncId: "sync-a", name: "Home", encrypted: true },
  ]);
});

it.each([
  ["a deleted one", { ...FILE, deleted: 1 }],
  ["one with no sync id", { ...FILE, groupId: null }],
  ["one with an empty sync id", { ...FILE, groupId: "" }],
  ["what isn't a file", null],
])("isn't %s", (_, file) => {
  expect(listedBudgetOf(file)).toEqual([]);
});

it("refuses what isn't an API key before asking anyone", () => {
  expect(() =>
    createBudgetList({
      serverUrl: "https://actual.example.test",
      credential: { kind: "api-key", key: "a-password" },
    }),
  ).toThrow(expect.objectContaining({ code: "invalid-connection" }));
});
