// The answer from the rows that matched, and the searches that ask for
// two things at odds; the filters themselves are checked end to end
// (test/e2e/tools-user-c.test.ts).

import { expect, it } from "vitest";
import { budgetFormatFromPrefs } from "../actual/format.js";
import { ACCOUNTS, GROUPS, PAYEES, USD } from "../testing/budget.js";
import { row } from "../testing/rows.js";
import {
  describeSearch,
  matcher,
  searchTransactions,
} from "./search-transactions.js";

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

it("names what each row refers to, and totals past the page", () => {
  const rows = [
    row({ payeeId: "p2", categoryId: "food", amount: -300 }),
    row({ transferAccountId: "card", payeeId: "p3", amount: -200 }),
    row({ parentId: "s", parentNotes: "Shop", amount: 50, reconciled: true }),
  ];
  const answer = describeSearch(
    { accounts: ACCOUNTS, groups: GROUPS, payees: PAYEES, format: USD },
    rows,
    { limit: 2, offset: 0 },
  );
  expect(answer.transactions).toHaveLength(2);
  expect(answer.transactions[0]).toMatchObject({
    account: "Account checking",
    payee: "Café Olé",
    category: "Food",
  });
  expect(answer.transactions[1]).toMatchObject({
    transferTo: "Account card",
    category: null,
  });
  expect(answer).toMatchObject({
    totals: {
      count: 3,
      in: { cents: 50 },
      out: { cents: -500 },
      net: { cents: -450 },
    },
    nextOffset: 2,
  });
});
