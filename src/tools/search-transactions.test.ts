// The searches that ask for two things at odds; the filters themselves
// are checked end to end (test/e2e/tools-user-c.test.ts).

import { expect, it } from "vitest";
import { budgetFormatFromPrefs } from "../actual/format.js";
import { matcher, searchTransactions } from "./search-transactions.js";

const EMPTY = {
  accounts: [],
  groups: [],
  payees: [],
  format: budgetFormatFromPrefs({}),
};

it.each([
  { uncategorized: true, category: "Food" },
  { minCents: 200, maxCents: 100 },
])("refuses %j", (args) => {
  const asked = searchTransactions.input.parse(args) as Parameters<
    typeof matcher
  >[1];
  expect(() => matcher(EMPTY, asked)).toThrow(
    expect.objectContaining({ code: "invalid-request" }),
  );
});
