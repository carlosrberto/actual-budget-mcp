// What an update or a delete is refused for, over plain data: each is a
// row that others go with, one the person has locked, or one that isn't
// what the call says (decision 0028).

import { describe, expect, it } from "vitest";
import { ACCOUNTS, GROUPS, PAYEES } from "../testing/budget.js";
import { row } from "../testing/rows.js";
import { checkRemoval, checkUpdate, pending } from "./edit-rules.js";
import type { ActualError } from "./errors.js";
import type {
  Transaction,
  TransactionFields,
  TransactionState,
} from "./types.js";
import type { BudgetParts } from "./write-rules.js";

const PARTS: BudgetParts = {
  accounts: ACCOUNTS,
  categoryIds: new Set(
    GROUPS.flatMap((group) => group.categories.map(({ id }) => id)),
  ),
  payees: PAYEES,
};

const STORED: Partial<Transaction> = {
  id: "t",
  accountId: "checking",
  date: "2026-12-01",
  amount: -1250,
  payeeId: "p1",
  categoryId: "food",
  notes: "bread",
};

const stateOf = (transaction: Transaction): TransactionState => {
  const { accountId, date, amount, payeeId, categoryId, notes } = transaction;
  return { accountId, date, amount, payeeId, categoryId, notes };
};

/** The row, with `change`, and a call that says exactly what it is. */
function asked(change: Partial<Transaction>, wrong = {}) {
  const transaction = row({ ...STORED, ...change });
  return {
    transaction,
    call: {
      transactionId: "t",
      current: { ...stateOf(transaction), ...wrong },
    },
  };
}

function refusal(run: () => void): { code: string; message: string } {
  try {
    run();
  } catch (thrown) {
    const { code, message } = thrown as ActualError;
    return { code, message };
  }
  throw new Error("expected a refusal");
}

const update = (
  to: TransactionFields,
  change: Partial<Transaction> = {},
  { wrong = {}, isSplit = false } = {},
) => {
  const { transaction, call } = asked(change, wrong);
  checkUpdate(
    { transaction: { ...transaction, isSplit } },
    { ...call, to },
    PARTS,
  );
};

const remove = (
  change: Partial<Transaction> = {},
  { wrong = {}, isSplit = false } = {},
) => {
  const { transaction, call } = asked(change, wrong);
  checkRemoval({ transaction: { ...transaction, isSplit } }, call, PARTS);
};

/** One field at a time: each comparison is needed. */
const WRONG: [string, Partial<TransactionState>][] = [
  ["account", { accountId: "card" }],
  ["day", { date: "2026-12-02" }],
  ["amount", { amount: -1251 }],
  ["direction", { amount: 1250 }],
  ["payee", { payeeId: "p2" }],
  ["payee, said to be none", { payeeId: null }],
  ["category", { categoryId: "pets" }],
  ["category, said to be none", { categoryId: null }],
  ["notes", { notes: "Bread" }],
  ["notes, said to be none", { notes: null }],
];

describe("pending", () => {
  const stored = row(STORED);

  it("keeps only what isn't so already", () => {
    expect(
      pending(
        stored,
        {
          accountId: "checking",
          date: "2026-12-01",
          amount: -1250,
          payee: { id: "p1" },
          notes: "bread",
        },
        PAYEES,
      ),
    ).toEqual({});
    const other: TransactionFields = {
      accountId: "card",
      date: "2026-12-02",
      amount: 1250,
      payee: { id: "p2" },
      notes: "milk",
    };
    expect(pending(stored, other, PAYEES)).toEqual(other);
  });

  it("keeps a payee or notes to clear, and takes empty notes for none", () => {
    const none = { payee: null, notes: null };
    expect(pending(stored, none, PAYEES)).toEqual(none);
    const bare = row({ ...STORED, payeeId: null, notes: "" });
    expect(pending(bare, none, PAYEES)).toEqual({});
  });

  it("finds a new payee made since, by its name", () => {
    const named = (newName: string) =>
      pending(stored, { payee: { newName } }, PAYEES);
    expect(named("CORNER market")).toEqual({});
    expect(named("Book Shop")).toEqual({ payee: { newName: "Book Shop" } });
  });
});

describe("checkUpdate", () => {
  it.each<[string, TransactionFields, Partial<Transaction>]>([
    ["another account", { accountId: "card" }, {}],
    ["another day", { date: "2026-11-30" }, {}],
    ["another amount", { amount: 1 }, {}],
    ["another payee", { payee: { id: "p2" } }, {}],
    ["a payee to make", { payee: { newName: "Book Shop" } }, {}],
    ["no payee", { payee: null }, {}],
    ["no notes", { notes: null }, {}],
    ["a cleared one", { amount: 1 }, { cleared: true }],
    ["one off budget", { amount: 1 }, { accountId: "pension" }],
    [
      "a move off budget, uncategorized",
      { accountId: "pension" },
      { categoryId: null },
    ],
    ["the notes of a reconciled one", { notes: "x" }, { reconciled: true }],
    [
      "the notes of a starting balance",
      { notes: "x" },
      { startingBalance: true },
    ],
    [
      "the payee and notes of a part of a split",
      { payee: { id: "p2" }, notes: "x" },
      { parentId: "whole" },
    ],
  ])("takes %s", (_, to, change) => {
    expect(() => update(to, change)).not.toThrow();
  });

  it.each<[string, TransactionFields, Partial<Transaction>, string, RegExp]>([
    [
      "one side of a transfer",
      { notes: "x" },
      { transferId: "other", transferAccountId: "card" },
      "invalid-request",
      /is a transfer/,
    ],
    [
      "a transfer with no other side",
      { notes: "x" },
      { transferAccountId: "card" },
      "invalid-request",
      /is a transfer/,
    ],
    [
      "a linked one whose payee isn't an account",
      { notes: "x" },
      { transferId: "other" },
      "invalid-request",
      /is a transfer/,
    ],
    [
      "the amount of a part of a split",
      { amount: -1 },
      { parentId: "whole" },
      "invalid-request",
      /add up/,
    ],
    [
      "the day of a part of a split",
      { date: "2026-12-02" },
      { parentId: "whole" },
      "invalid-request",
      /the day of the whole/,
    ],
    [
      "the account of a part of a split",
      { accountId: "card" },
      { parentId: "whole" },
      "invalid-request",
      /the day of the whole/,
    ],
    [
      "one in a closed account",
      { notes: "x" },
      { accountId: "old" },
      "invalid-request",
      /account is closed/,
    ],
    [
      "a move to a closed account",
      { accountId: "old" },
      {},
      "invalid-request",
      /move it to is closed/,
    ],
    [
      "a move to an account there isn't",
      { accountId: "x" },
      {},
      "not-found",
      /account/,
    ],
    [
      "a categorized one off budget",
      { accountId: "pension" },
      {},
      "invalid-request",
      /Clear its category/,
    ],
    [
      "a payee that is an account",
      { payee: { id: "p3" } },
      {},
      "invalid-request",
      /transfer/,
    ],
    ["a payee there isn't", { payee: { id: "x" } }, {}, "not-found", /payee/],
    [
      "a day there isn't",
      { date: "2026-02-30" },
      {},
      "invalid-request",
      /real days/,
    ],
    ["an amount of 0", { amount: 0 }, {}, "invalid-request", /not 0/],
    [
      "notes too long",
      { notes: "x".repeat(501) },
      {},
      "invalid-request",
      /500/,
    ],
  ])("refuses %s", (_, to, change, code, message) => {
    const refused = refusal(() => update(to, change));
    expect(refused.code).toBe(code);
    expect(refused.message).toMatch(message);
  });

  it("refuses the whole of a split", () => {
    expect(
      refusal(() => update({ notes: "x" }, {}, { isSplit: true })).message,
    ).toMatch(/whole of a split/);
  });

  it.each<[string, TransactionFields]>([
    ["account", { accountId: "card" }],
    ["day", { date: "2026-12-02" }],
    ["amount", { amount: -1 }],
    ["payee", { payee: null }],
    ["amount, with its notes", { amount: -1, notes: "x" }],
  ])("refuses a locked one's %s", (_, to) => {
    expect(refusal(() => update(to, { reconciled: true })).message).toMatch(
      /is reconciled/,
    );
    expect(
      refusal(() => update(to, { startingBalance: true })).message,
    ).toMatch(/starting balance/);
  });

  it.each(WRONG)("refuses one that has another %s by now", (_, wrong) => {
    expect(refusal(() => update({ notes: "x" }, {}, { wrong })).code).toBe(
      "changed-since",
    );
  });
});

describe("checkRemoval", () => {
  it("takes a plain one, cleared, off budget or without anything", () => {
    expect(() => remove()).not.toThrow();
    expect(() => remove({ cleared: true })).not.toThrow();
    expect(() =>
      remove({ accountId: "pension", categoryId: null }),
    ).not.toThrow();
    expect(() =>
      remove(
        { payeeId: null, categoryId: null, notes: "" },
        {
          wrong: { notes: null },
        },
      ),
    ).not.toThrow();
  });

  it.each<[string, Partial<Transaction>, RegExp]>([
    [
      "one side of a transfer",
      { transferId: "other", transferAccountId: "card" },
      /is a transfer/,
    ],
    ["a part of a split", { parentId: "whole" }, /can't be deleted alone/],
    ["a reconciled one", { reconciled: true }, /is reconciled/],
    ["a starting balance", { startingBalance: true }, /starting balance/],
    ["one in a closed account", { accountId: "old" }, /account is closed/],
  ])("refuses %s", (_, change, message) => {
    const refused = refusal(() => remove(change));
    expect(refused.code).toBe("invalid-request");
    expect(refused.message).toMatch(message);
  });

  it("refuses the whole of a split", () => {
    expect(refusal(() => remove({}, { isSplit: true })).message).toMatch(
      /whole of a split/,
    );
  });

  it.each(WRONG)("refuses one that has another %s by now", (_, wrong) => {
    expect(refusal(() => remove({}, { wrong })).code).toBe("changed-since");
  });
});

it("gives reasons short enough to cross from the worker", () => {
  // protocol.ts drops a reason over 300 characters.
  for (const change of [
    { transferId: "other" },
    { parentId: "whole" },
    { reconciled: true },
    { startingBalance: true },
  ]) {
    const { message } = refusal(() => update({ amount: -1 }, change));
    expect(message.length).toBeLessThan(300);
  }
  expect(
    refusal(() => remove({}, { wrong: { notes: "x" } })).message.length,
  ).toBeLessThan(300);
});
