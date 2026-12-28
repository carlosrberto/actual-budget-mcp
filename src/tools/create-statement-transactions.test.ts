// Adding a statement's missing transactions, over a fake budget: what the
// adapter is asked, the duplicates refused, and what the log keeps. What the
// adapter refuses is src/actual/changes.test.ts's.

import { describe, expect, it } from "vitest";
import type { Transaction, TransactionRange } from "../actual/index.js";
import { KEY, PAYEE_ID, setup } from "../testing/change-tool.js";
import { row } from "../testing/rows.js";
import {
  createStatementTransactions,
  idOfItem,
} from "./create-statement-transactions.js";

const ITEMS = [
  { date: "2026-12-10", amount: "-12.50", newPayee: "Corner Bakery" },
  { date: "2026-12-11", amount: "30", payee: "Café Olé", category: "food" },
  { date: "2026-12-12", amount: "-4", notes: "a secret note" },
];
const ASKED = {
  account: "Account checking",
  transactions: ITEMS,
  requestKey: KEY,
};

function adding(rows: readonly Transaction[] = []) {
  const ranges: TransactionRange[] = [];
  const made = setup(createStatementTransactions, {
    transactions: async (range) => {
      ranges.push(range);
      return rows;
    },
  });
  return { ...made, ranges };
}

it("asks for them all at once, cleared, by ids from the key and their place", async () => {
  const { call, createdMany, ranges } = adding();
  const answer = await call(ASKED);
  expect(createdMany).toEqual([
    {
      transactions: [
        {
          id: idOfItem(KEY, 0),
          accountId: "checking",
          date: "2026-12-10",
          amount: -1250,
          payee: { newName: "Corner Bakery" },
          categoryId: null,
          notes: null,
          cleared: true,
          fillFromRules: true,
        },
        expect.objectContaining({
          id: idOfItem(KEY, 1),
          amount: 3000,
          payee: { id: "p2" },
          categoryId: "food",
        }),
        expect.objectContaining({
          id: idOfItem(KEY, 2),
          amount: -400,
          payee: null,
          notes: "a secret note",
        }),
      ],
    },
  ]);
  // The duplicates are looked for a week around them.
  expect(ranges).toEqual([
    {
      accountId: "checking",
      start: "2026-12-03",
      end: "2026-12-19",
      whole: true,
    },
  ]);
  expect(answer).toMatchObject({
    created: true,
    createdCount: 3,
    transactions: [
      {
        transaction: { payee: "Corner Bakery", cleared: true },
        schedule: null,
      },
      { transaction: { payee: "Café Olé" } },
      { transaction: { notes: "a secret note" } },
    ],
  });
});

it("makes ids that don't depend on how long the list is", () => {
  expect(idOfItem(KEY, 0)).not.toBe(idOfItem(KEY, 1));
  expect(idOfItem(KEY, 0)).not.toBe(idOfItem("another-key", 0));
});

it("leaves out the rules when asked", async () => {
  const { call, createdMany } = adding();
  await call({ ...ASKED, applyRules: false });
  expect(
    createdMany[0]?.transactions.some((one) => "fillFromRules" in one),
  ).toBe(false);
});

describe("a possible duplicate", () => {
  it("is one the account may have, within a week, reconciled too", async () => {
    const there = row({
      id: "near",
      date: "2026-12-16",
      amount: -1250,
      reconciled: true,
    });
    const { refused, createdMany } = adding([there]);
    const failure = await refused(ASKED);
    expect(failure.code).toBe("possible-duplicate");
    expect(failure.message).toContain("transactions[0] (id near)");
    expect(createdMany).toEqual([]);
  });

  it("is one given twice, and the person's yes covers that one alone", async () => {
    const twice = [ITEMS[2], { ...ITEMS[2], notes: undefined }];
    const { refused, call, createdMany } = adding();
    const failure = await refused({ ...ASKED, transactions: twice });
    expect(failure.message).toContain(
      "transactions[1] (the day and amount of transactions[0])",
    );
    const yes = [ITEMS[2], { ...ITEMS[2], allowDuplicate: true }];
    await call({ ...ASKED, transactions: yes });
    expect(createdMany).toHaveLength(1);
  });

  it("isn't looked for in a repeat, which finds its own ids", async () => {
    const first = row({
      id: idOfItem(KEY, 0),
      date: "2026-12-10",
      amount: -1250,
    });
    const { call, createdMany } = adding([first]);
    await call(ASKED);
    expect(createdMany).toHaveLength(1);
  });

  it("isn't looked for when the person said yes to each", async () => {
    const { call, ranges } = adding();
    await call({
      ...ASKED,
      transactions: ITEMS.map((item) => ({ ...item, allowDuplicate: true })),
    });
    expect(ranges).toEqual([]);
  });
});

describe("what is refused before the budget is changed", () => {
  it.each([
    [{ amount: "-0" }, "transactions[1]: The amount can't be 0."],
    [
      { date: "2010-01-01" },
      "transactions[1]: That day is more than ten years",
    ],
    [
      { payee: "p1", newPayee: "Both" },
      "transactions[1]: Give `payee` or `newPayee`",
    ],
    [
      { category: "nothing like it" },
      "transactions[1]: The budget has no category",
    ],
  ])("an item with %j", async (change, message) => {
    const { refused, createdMany } = adding();
    const transactions = [ITEMS[0], { ...ITEMS[1], ...change }];
    expect((await refused({ ...ASKED, transactions })).message).toContain(
      message,
    );
    expect(createdMany).toEqual([]);
  });

  it("every item at fault, by reason, ten places of each at most", async () => {
    const { refused, createdMany } = adding();
    const unknown = { ...ITEMS[2], category: "nothing like it" };
    const transactions = [
      ...Array.from({ length: 12 }, () => unknown),
      { ...ITEMS[2], amount: "0" },
      ITEMS[2],
      { ...ITEMS[2], amount: "-0.00" },
    ];
    const failure = await refused({ ...ASKED, transactions });
    expect(failure.message).toMatch(/^Nothing was added\. /);
    expect(failure.message).toContain(
      "transactions[0, 1, 2, 3, 4, 5, 6, 7, 8, 9] and 2 more: The budget has no category",
    );
    expect(failure.message).toContain(
      "transactions[12, 14]: The amount can't be 0.",
    );
    expect(createdMany).toEqual([]);
  });

  it("a list that is empty, too long, or has a split", () => {
    const { accepts } = adding();
    expect(accepts({ ...ASKED, transactions: [] })).toBe(false);
    expect(
      accepts({
        ...ASKED,
        transactions: Array.from({ length: 101 }, () => ITEMS[2]),
      }),
    ).toBe(false);
    expect(
      accepts({ ...ASKED, transactions: [{ ...ITEMS[0], splits: [] }] }),
    ).toBe(false);
    expect(accepts({ ...ASKED, cleared: false })).toBe(false);
  });
});

it("logs the ids it added and the payee it made, and nothing of what they say", async () => {
  const { call, logged } = adding();
  await call(ASKED);
  const ids = [0, 1, 2].map((place) => idOfItem(KEY, place));
  expect(logged).toEqual([
    {
      level: "info",
      event: "write",
      tool: "create_statement_transactions",
      outcome: "ok",
      ids: [...ids, PAYEE_ID],
    },
  ]);
  const text = JSON.stringify(logged);
  for (const secret of ["Bakery", "secret", "12.5", "1250", "2026-12"]) {
    expect(text).not.toContain(secret);
  }
});
