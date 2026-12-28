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
  checkRepeat,
} from "./write-rules.js";

const PARTS: BudgetParts = {
  accounts: [...ACCOUNTS, { id: "house", offBudget: true, closed: false }],
  categoryIds: new Set(
    GROUPS.flatMap((group) => group.categories.map(({ id }) => id)),
  ),
  payees: PAYEES,
};

const NEW: NewTransaction = {
  id: "7c9e6679-7425-40de-944b-e07fc1f90ae7",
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
    ["an id that isn't a UUID", { id: "t" }, "invalid-request", /UUID/],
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

describe("checkNewTransaction, for a split", () => {
  const part = { id: NEW.id, amount: -1000, categoryId: "food", notes: null };
  const rest = { ...part, amount: -250, categoryId: "pets" };
  const split = (change: Partial<NewTransaction> = {}): NewTransaction => ({
    ...NEW,
    categoryId: null,
    parts: [part, rest],
    ...change,
  });

  it("takes parts that add up exactly", () => {
    expect(() => checkNewTransaction(split(), PARTS)).not.toThrow();
  });

  it.each<[string, Partial<NewTransaction>, string, RegExp]>([
    [
      "parts a cent short",
      { parts: [part, { ...rest, amount: -249 }] },
      "invalid-request",
      /don't add up/,
    ],
    [
      "parts a cent over",
      { parts: [part, { ...rest, amount: -251 }] },
      "invalid-request",
      /don't add up/,
    ],
    [
      "parts that go the other way",
      { amount: 1250 },
      "invalid-request",
      /don't add up/,
    ],
    [
      "one part",
      { parts: [{ ...part, amount: -1250 }] },
      "invalid-request",
      /two parts/,
    ],
    ["no parts", { parts: [] }, "invalid-request", /two parts/],
    [
      "a part of 0",
      {
        parts: [
          { ...part, amount: -1250 },
          { ...rest, amount: 0 },
        ],
      },
      "invalid-request",
      /not 0/,
    ],
    [
      "a category of its own",
      { categoryId: "food" },
      "invalid-request",
      /no category of its own/,
    ],
    [
      "a part whose category isn't there",
      { parts: [part, { ...rest, categoryId: "x" }] },
      "not-found",
      /category/,
    ],
    [
      "a part whose id isn't a UUID",
      { parts: [part, { ...rest, id: "t" }] },
      "invalid-request",
      /UUID/,
    ],
    [
      "a part whose notes are too long",
      { parts: [part, { ...rest, notes: "x".repeat(501) }] },
      "invalid-request",
      /500/,
    ],
    [
      "an off-budget account",
      { accountId: "pension" },
      "invalid-request",
      /off budget/,
    ],
    [
      "an account's payee",
      { payee: { id: "p3" } },
      "invalid-request",
      /is a transfer/,
    ],
  ])("refuses %s", (_, change, code, message) => {
    const refused = refusal(() => checkNewTransaction(split(change), PARTS));
    expect(refused.code).toBe(code);
    expect(refused.message).toMatch(message);
  });

  it("takes a repeat with the same parts, and no other", () => {
    const found = row({ ...NEW, payeeId: "p1", categoryId: null });
    const stored = [part, rest].map((item) => row({ ...item }));
    const check = (asked: NewTransaction, there = stored) =>
      checkRepeat(found, asked, PAYEES, there);
    expect(() => check(split())).not.toThrow();
    const others: NewTransaction[] = [
      split({ parts: [rest, part] }),
      split({ parts: [part, { ...rest, categoryId: "food" }] }),
      split({ parts: [part, { ...rest, amount: -249 }] }),
      split({ parts: [part, { ...rest, notes: "x" }] }),
      split({ parts: [part, { ...rest, id: "other" }] }),
      { ...NEW, categoryId: null },
    ];
    for (const asked of others) {
      expect(refusal(() => check(asked)).message).toContain("was used for");
    }
    expect(refusal(() => check(split(), [])).message).toContain("was used for");
  });
});

describe("checkCategoryChange", () => {
  const check = (
    stored: Partial<Transaction>,
    asked: Partial<CategoryChange> = {},
    isSplit = false,
  ) =>
    checkCategoryChange(
      { transaction: row({ id: "t", ...stored, isSplit }) },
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

describe("checkRepeat", () => {
  const found = (change: Partial<Transaction> = {}) =>
    row({
      id: NEW.id,
      accountId: "checking",
      date: "2026-12-01",
      amount: -1250,
      payeeId: "p1",
      categoryId: "food",
      notes: "for the week",
      cleared: false,
      ...change,
    });
  const check = (
    asked: Partial<NewTransaction> = {},
    change: Partial<Transaction> = {},
  ) => checkRepeat(found(change), { ...NEW, ...asked }, PAYEES);

  it("takes the same request, its new payee made since", () => {
    expect(() => check()).not.toThrow();
    expect(() => check({ payee: { newName: "CORNER market" } })).not.toThrow();
    expect(() =>
      check(
        { payee: null, categoryId: null, notes: null },
        { payeeId: null, categoryId: null, notes: null },
      ),
    ).not.toThrow();
  });

  it("takes any category and notes where the request left them out", () => {
    const left = { categoryId: null, notes: null };
    expect(() => check(left)).not.toThrow();
    // What it gave is still compared.
    expect(() => check({ categoryId: null }, { notes: "x" })).toThrow();
    expect(() => check({ notes: null }, { categoryId: "clubs" })).toThrow();
  });

  // One field at a time: each comparison is needed.
  it.each<[string, Partial<NewTransaction>]>([
    ["another account", { accountId: "card" }],
    ["another day", { date: "2026-12-02" }],
    ["another amount", { amount: -1251 }],
    ["the other direction", { amount: 1250 }],
    ["another payee", { payee: { id: "p2" } }],
    ["another new payee", { payee: { newName: "Book Shop" } }],
    [
      "a new payee named as another there is",
      { payee: { newName: "Café Olé" } },
    ],
    ["no payee", { payee: null }],
    ["another category", { categoryId: "clubs" }],
    ["other notes", { notes: "for the month" }],
    ["another cleared state", { cleared: true }],
  ])("refuses the same key with %s", (_, asked) => {
    const refused = refusal(() => check(asked));
    expect(refused.code).toBe("invalid-request");
    expect(refused.message).toContain("used for a different transaction");
  });
});
