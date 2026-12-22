// A new transfer over plain data: what it is refused for, what a repeat
// must find, and the two rows it becomes (decision 0029).

import { describe, expect, it } from "vitest";
import { ACCOUNTS } from "../testing/budget.js";
import { row } from "../testing/rows.js";
import type { ActualError } from "./errors.js";
import { linkedTo, rowsOfTransaction, rowsOfTransfer } from "./new-rows.js";
import { checkNewTransfer, checkTransferRepeat } from "./transfer-rules.js";
import type { NewTransfer, Transaction } from "./types.js";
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

function refusal(run: () => void): { code: string; message: string } {
  try {
    run();
  } catch (thrown) {
    const { code, message } = thrown as ActualError;
    return { code, message };
  }
  throw new Error("expected a refusal");
}

describe("checkNewTransfer", () => {
  it.each<[string, Partial<NewTransfer>]>([
    ["one within the budget", {}],
    [
      "one out of it, with a category",
      { toAccountId: "pension", categoryId: "food" },
    ],
    [
      "one into it, with a category",
      { fromAccountId: "pension", categoryId: "food" },
    ],
    ["one out of it, without", { toAccountId: "pension" }],
    ["one all outside it", { fromAccountId: "pension", toAccountId: "house" }],
  ])("takes %s", (_, change) => {
    expect(() => checkNewTransfer({ ...MOVE, ...change }, PARTS)).not.toThrow();
  });

  it.each<[string, Partial<NewTransfer>, string, RegExp]>([
    [
      "one to the same account",
      { toAccountId: "checking" },
      "invalid-request",
      /two different/,
    ],
    [
      "one from a closed account",
      { fromAccountId: "old" },
      "invalid-request",
      /closed/,
    ],
    [
      "one to a closed account",
      { toAccountId: "old" },
      "invalid-request",
      /closed/,
    ],
    [
      "one from an account there isn't",
      { fromAccountId: "x" },
      "not-found",
      /account/,
    ],
    [
      "one to an account there isn't",
      { toAccountId: "x" },
      "not-found",
      /account/,
    ],
    [
      "a category within the budget",
      { categoryId: "food" },
      "invalid-request",
      /only between/,
    ],
    [
      "a category all outside it",
      { fromAccountId: "pension", toAccountId: "house", categoryId: "food" },
      "invalid-request",
      /only between/,
    ],
    [
      "a category there isn't",
      { toAccountId: "pension", categoryId: "x" },
      "not-found",
      /category/,
    ],
    ["an amount of 0", { amount: 0 }, "invalid-request", /not 0/],
    ["a negative amount", { amount: -5000 }, "invalid-request", /positive/],
    [
      "a day there isn't",
      { date: "2026-02-30" },
      "invalid-request",
      /real days/,
    ],
    ["notes too long", { notes: "x".repeat(501) }, "invalid-request", /500/],
    ["an id that isn't a UUID", { toId: "t" }, "invalid-request", /UUID/],
  ])("refuses %s", (_, change, code, message) => {
    const refused = refusal(() =>
      checkNewTransfer({ ...MOVE, ...change }, PARTS),
    );
    expect(refused.code).toBe(code);
    expect(refused.message).toMatch(message);
  });
});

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

  it("aren't made without a payee for each account", () => {
    expect(
      refusal(() => rowsOfTransfer(MOVE, { ...PARTS, payees: [] })).code,
    ).toBe("not-found");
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

describe("checkTransferRepeat", () => {
  const sides = (
    fromChange: Partial<Transaction> = {},
    toChange: Partial<Transaction> = {},
  ): [Transaction, Transaction] => {
    const shared = { date: MOVE.date, notes: MOVE.notes, cleared: false };
    return [
      row({
        ...shared,
        id: FROM,
        accountId: "checking",
        amount: -5000,
        transferId: TO,
        transferAccountId: "card",
        ...fromChange,
      }),
      row({
        ...shared,
        id: TO,
        accountId: "card",
        amount: 5000,
        transferId: FROM,
        transferAccountId: "checking",
        ...toChange,
      }),
    ];
  };

  it("takes the same transfer, its category on either side", () => {
    expect(() => checkTransferRepeat(...sides(), MOVE)).not.toThrow();
    const asked = { ...MOVE, categoryId: "food" };
    for (const [from, to] of [
      sides({ categoryId: "food" }),
      sides({}, { categoryId: "food" }),
    ] as const) {
      expect(() => checkTransferRepeat(from, to, asked)).not.toThrow();
    }
  });

  it.each<[string, Partial<NewTransfer>]>([
    ["another account it leaves", { fromAccountId: "pension" }],
    ["another account it enters", { toAccountId: "pension" }],
    ["another day", { date: "2026-12-02" }],
    ["another amount", { amount: 5001 }],
    ["a category", { categoryId: "food" }],
    ["other notes", { notes: null }],
    ["another cleared state", { cleared: true }],
  ])("refuses the same key with %s", (_, change) => {
    expect(
      refusal(() => checkTransferRepeat(...sides(), { ...MOVE, ...change }))
        .message,
    ).toContain("used for a different");
  });

  it.each<[string, [Transaction, Transaction]]>([
    ["unlinked on one side", sides({ transferId: null })],
    ["unlinked on the other", sides({}, { transferId: null })],
    ["whose other side has another amount", sides({}, { amount: 5001 })],
    ["whose other side has another day", sides({}, { date: "2026-12-05" })],
    [
      "whose payee is no longer the account",
      sides({ transferAccountId: null }),
    ],
  ])("refuses one %s since", (_, [from, to]) => {
    expect(
      refusal(() => checkTransferRepeat(from, to, MOVE)).message,
    ).toContain("used for a different");
  });
});
