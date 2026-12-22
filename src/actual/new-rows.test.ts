// The rows a new transaction, split or transfer becomes, over plain data.
// That Actual takes them for its own is tested end to end
// (test/e2e/writes-user-h.test.ts).

import { describe, expect, it } from "vitest";
import { ACCOUNTS } from "../testing/budget.js";
import {
  linkedTo,
  payingRows,
  rowsOfTransaction,
  rowsOfTransfer,
} from "./new-rows.js";
import type { NewTransfer } from "./types.js";
import type { BudgetParts } from "./write-rules.js";

const PARTS: BudgetParts = {
  accounts: [...ACCOUNTS, { id: "house", offBudget: true, closed: false }],
  categoryIds: new Set(["food"]),
  payees: ["checking", "card", "pension", "house"].map((id) => ({
    id: `payee-${id}`,
    name: id,
    transferAccountId: id,
  })),
};

const FROM = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
const TO = "8c9e6679-7425-40de-944b-e07fc1f90ae7";
const MOVE: NewTransfer = {
  fromId: FROM,
  toId: TO,
  fromAccountId: "checking",
  toAccountId: "card",
  date: "2026-12-01",
  amount: 5000,
  categoryId: null,
  notes: "for December",
  cleared: false,
};

describe("the rows of a transfer", () => {
  it("mirror each other, linked, each with the other account's payee", () => {
    const shared = { date: MOVE.date, notes: MOVE.notes, cleared: false };
    expect(rowsOfTransfer(MOVE, PARTS)).toEqual([
      {
        ...shared,
        id: FROM,
        account: "checking",
        amount: -5000,
        payee: "payee-card",
        transfer_id: TO,
      },
      {
        ...shared,
        id: TO,
        account: "card",
        amount: 5000,
        payee: "payee-checking",
        transfer_id: FROM,
      },
    ]);
  });

  it("have the category on the on-budget side alone, whichever it is", () => {
    const categories = (change: Partial<NewTransfer>) =>
      rowsOfTransfer({ ...MOVE, categoryId: "food", ...change }, PARTS).map(
        ({ category }) => category,
      );
    expect(categories({ toAccountId: "pension" })).toEqual(["food", undefined]);
    expect(categories({ fromAccountId: "pension" })).toEqual([
      undefined,
      "food",
    ]);
  });

  it("are both cleared when asked", () => {
    const rows = rowsOfTransfer({ ...MOVE, cleared: true }, PARTS);
    expect(rows.map(({ cleared }) => cleared)).toEqual([true, true]);
  });

  it("aren't made without a payee for each account", () => {
    expect(() => rowsOfTransfer(MOVE, { ...PARTS, payees: [] })).toThrow(
      /no payee to stand for it/,
    );
  });
});

describe("the rows of a split", () => {
  it("are the whole, and parts with its account, day, payee and state, in order", () => {
    const part = { amount: -100, categoryId: "food", notes: null };
    const rows = rowsOfTransaction(
      {
        id: FROM,
        accountId: "checking",
        date: "2026-12-01",
        amount: -200,
        payee: { id: "p1" },
        categoryId: null,
        notes: "all",
        cleared: true,
        parts: [
          { ...part, id: "a" },
          { ...part, id: "b", notes: "x" },
        ],
      },
      "p1",
    );
    const shared = {
      account: "checking",
      date: "2026-12-01",
      payee: "p1",
      cleared: true,
    };
    const child = {
      ...shared,
      amount: -100,
      category: "food",
      is_child: true,
      parent_id: FROM,
    };
    expect(rows).toEqual([
      { ...shared, id: FROM, amount: -200, notes: "all", is_parent: true },
      { ...child, id: "a", sort_order: 0 },
      { ...child, id: "b", notes: "x", sort_order: -1 },
    ]);
  });
});

describe("linkedTo", () => {
  const plain = {
    id: "a",
    account: "x",
    date: "2026-12-01",
    amount: 1,
    cleared: true,
  };

  it("links both sides of a transfer, and of a split the whole alone", () => {
    const sides = rowsOfTransfer(MOVE, PARTS);
    expect(linkedTo("s1", sides)).toEqual(
      sides.map((side) => ({ ...side, schedule: "s1" })),
    );
    const whole = { ...plain, is_parent: true as const };
    const part = { ...plain, is_child: true as const, parent_id: "a" };
    expect(linkedTo("s1", [whole, part])).toEqual([
      { ...whole, schedule: "s1" },
      part,
    ]);
  });

  it("leaves the rows as they are without one", () => {
    expect(linkedTo(null, [plain])).toEqual([plain]);
  });
});

describe("payingRows", () => {
  const plain = {
    id: "a",
    account: "x",
    date: "2026-12-01",
    amount: 1,
    cleared: true,
  };

  it("are a split's whole, as a plain row, without its parts", () => {
    const part = { ...plain, is_child: true as const, parent_id: "a" };
    expect(payingRows([{ ...plain, is_parent: true }, part])).toEqual([plain]);
  });

  it("are both sides of a transfer", () => {
    const sides = rowsOfTransfer(MOVE, PARTS);
    expect(payingRows(sides)).toEqual(sides);
  });
});
