// The answer from the rows that matched, and the searches that ask for
// two things at odds; the filters themselves are checked end to end
// (test/e2e/tools-user-c.test.ts).

import { describe, expect, it } from "vitest";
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

it("gives, on a split's part, the whole's own amount, or null if it isn't known", () => {
  const rows = [
    row({ parentId: "s", amount: -1000, parentAmount: -3000 }),
    row({ parentId: "gone", amount: -1000 }),
    row({ amount: -1000 }),
  ];
  const { transactions } = describeSearch({ ...EMPTY, format: USD }, rows, {
    limit: 3,
    offset: 0,
  });
  expect(transactions.map(({ split }) => split)).toEqual([
    {
      id: "s",
      notes: null,
      amount: { cents: -3000, formatted: "-$30.00" },
    },
    { id: "gone", notes: null, amount: null },
    undefined,
  ]);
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

describe("names that several share", () => {
  /** As long as Actual's own ids. */
  const uuid = (n: number) =>
    `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const twice = <T extends { id: string; name: string }>(item: T) => [
    { ...item, id: uuid(1) },
    { ...item, id: uuid(2) },
  ];
  const [account] = ACCOUNTS;
  const [group] = GROUPS;
  const [payee] = PAYEES;
  if (!account || !group?.categories[0] || !payee) throw new Error("no items");
  const TWINS = {
    accounts: twice(account),
    groups: [{ ...group, categories: twice(group.categories[0]) }],
    payees: twice(payee),
    format: USD,
  };
  const twin = row({
    id: uuid(3),
    accountId: uuid(1),
    payeeId: uuid(2),
    categoryId: uuid(1),
    transferAccountId: uuid(2),
    notes: "A note of a usual length",
  });
  const page = { limit: 100, offset: 0 };

  it("come with the id, and others without", () => {
    expect(describeSearch(TWINS, [twin], page).transactions[0]).toMatchObject({
      payee: payee.name,
      accountId: uuid(1),
      payeeId: uuid(2),
      categoryId: uuid(1),
      transferToId: uuid(2),
    });
    const [plain] = describeSearch(
      { accounts: ACCOUNTS, groups: GROUPS, payees: PAYEES, format: USD },
      [row({ payeeId: "p1", categoryId: "food", transferAccountId: "card" })],
      page,
    ).transactions;
    for (const key of ["accountId", "payeeId", "categoryId", "transferToId"]) {
      expect(plain).not.toHaveProperty(key);
    }
  });

  it("don't make the largest page too large (paging.ts)", () => {
    const answer = describeSearch(TWINS, Array(100).fill(twin), page);
    expect(JSON.stringify(answer).length).toBeLessThan(50_000);
  });
});
