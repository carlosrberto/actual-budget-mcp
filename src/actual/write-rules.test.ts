// The checks a change passes before it is written, over plain data: each
// is a thing Actual's library would take and store as something else.

import { describe, expect, it } from "vitest";
import { ACCOUNTS, GROUPS, PAYEES } from "../testing/budget.js";
import { row } from "../testing/rows.js";
import type { ActualError } from "./errors.js";
import type { CategoryChange, NewTransaction, Transaction } from "./types.js";
import {
  type BudgetParts,
  checkCategoryChange,
  checkNewTransaction,
} from "./write-rules.js";

const PARTS: BudgetParts = {
  accounts: [...ACCOUNTS, { id: "house", offBudget: true, closed: false }],
  categoryIds: new Set(
    GROUPS.flatMap((group) => group.categories.map(({ id }) => id)),
  ),
  payees: PAYEES,
};

const NEW: NewTransaction = {
  id: "t",
  accountId: "checking",
  date: "2026-12-01",
  amount: -1250,
  payee: { id: "p1" },
  categoryId: "food",
  notes: "for the week",
  cleared: false,
};

function refusal(run: () => void): { code: string; message: string } {
  try {
    run();
  } catch (thrown) {
    const { code, message } = thrown as ActualError;
    return { code, message };
  }
  throw new Error("expected a refusal");
}

describe("checkNewTransaction", () => {
  it.each<[string, Partial<NewTransaction>]>([
    ["a full one", {}],
    ["money in", { amount: 1 }],
    [
      "no payee, category nor notes",
      { payee: null, categoryId: null, notes: null },
    ],
    ["a payee to make", { payee: { newName: "Book Shop" } }],
    [
      "one off budget, uncategorized",
      { accountId: "pension", categoryId: null },
    ],
    ["a hidden category", { categoryId: "pets" }],
    ["an income category", { categoryId: "salary", amount: 100 }],
    ["notes of several lines", { notes: "one\ntwo" }],
  ])("takes %s", (_, change) => {
    expect(() =>
      checkNewTransaction({ ...NEW, ...change }, PARTS),
    ).not.toThrow();
  });

  it.each<[string, Partial<NewTransaction>, string, RegExp]>([
    ["an account there isn't", { accountId: "x" }, "not-found", /account/],
    ["a closed account", { accountId: "old" }, "invalid-request", /closed/],
    [
      "a day there isn't",
      { date: "2026-02-30" },
      "invalid-request",
      /real days/,
    ],
    ["an amount of 0", { amount: 0 }, "invalid-request", /not 0/],
    ["half a cent", { amount: -12.5 }, "invalid-request", /whole number/],
    ["no number", { amount: Number.NaN }, "invalid-request", /whole number/],
    ["a vast amount", { amount: 1e13 }, "invalid-request", /whole number/],
    ["a category there isn't", { categoryId: "x" }, "not-found", /category/],
    ["a group as category", { categoryId: "daily" }, "not-found", /category/],
    [
      "a category off budget",
      { accountId: "pension" },
      "invalid-request",
      /off budget/,
    ],
    ["a payee there isn't", { payee: { id: "x" } }, "not-found", /payee/],
    [
      "an account's payee: half a transfer",
      { payee: { id: "p3" } },
      "invalid-request",
      /transfer/,
    ],
    [
      "a new payee that exists",
      { payee: { newName: "corner market" } },
      "invalid-request",
      /already has that name/,
    ],
    [
      "a new payee named as an account",
      { payee: { newName: "Account card" } },
      "invalid-request",
      /already has that name/,
    ],
    ["a nameless payee", { payee: { newName: "" } }, "invalid-request", /1 to/],
    [
      "a payee with spaces around",
      { payee: { newName: " Shop" } },
      "invalid-request",
      /spaces around/,
    ],
    [
      "a payee's name too long",
      { payee: { newName: "x".repeat(101) } },
      "invalid-request",
      /1 to 100/,
    ],
    [
      "a payee's name on two lines",
      { payee: { newName: "a\nb" } },
      "invalid-request",
      /one line/,
    ],
    ["notes too long", { notes: "x".repeat(501) }, "invalid-request", /500/],
  ])("refuses %s", (_, change, code, message) => {
    const refused = refusal(() =>
      checkNewTransaction({ ...NEW, ...change }, PARTS),
    );
    expect(refused.code).toBe(code);
    expect(refused.message).toMatch(message);
  });
});

describe("checkCategoryChange", () => {
  const check = (
    stored: Partial<Transaction>,
    asked: Partial<CategoryChange> = {},
    isSplit = false,
  ) =>
    checkCategoryChange(
      { transaction: row({ id: "t", ...stored }), isSplit },
      { transactionId: "t", from: null, to: "food", ...asked },
      PARTS,
    );

  it("takes the first category, another in place of the one named, and none", () => {
    expect(() => check({})).not.toThrow();
    expect(() =>
      check({ categoryId: "clubs" }, { from: "clubs" }),
    ).not.toThrow();
    expect(() =>
      check({ categoryId: "clubs" }, { from: "clubs", to: null }),
    ).not.toThrow();
  });

  it("takes a part of a split, and a transfer that leaves the budget", () => {
    expect(() => check({ parentId: "whole" })).not.toThrow();
    expect(() => check({ transferAccountId: "pension" })).not.toThrow();
  });

  it.each<
    [string, Partial<Transaction>, Partial<CategoryChange>, string, RegExp]
  >([
    ["a category there isn't", {}, { to: "x" }, "not-found", /category/],
    [
      "one off budget",
      { accountId: "pension" },
      {},
      "invalid-request",
      /off budget/,
    ],
    [
      "a transfer within the budget",
      { transferAccountId: "card" },
      {},
      "invalid-request",
      /transfer/,
    ],
    [
      "one that got a category meanwhile",
      { categoryId: "clubs" },
      {},
      "changed-since",
      /read it again/,
    ],
    [
      "one that has another category",
      { categoryId: "clubs" },
      { from: "pets", to: null },
      "changed-since",
      /read it again/,
    ],
    ["one that lost its category", {}, { from: "clubs" }, "changed-since", /./],
  ])("refuses %s", (_, stored, asked, code, message) => {
    const refused = refusal(() => check(stored, asked));
    expect(refused.code).toBe(code);
    expect(refused.message).toMatch(message);
  });

  it("refuses the whole of a split, to clear it too", () => {
    for (const to of ["food", null]) {
      expect(refusal(() => check({}, { to }, true)).message).toMatch(
        /a part's id/,
      );
    }
  });
});
