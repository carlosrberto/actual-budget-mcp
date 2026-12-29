// create_transaction, update_transaction_category and what every change
// shares, over a fake budget (edits.test.ts and create-transfer.test.ts
// have the others): what an argument
// becomes, what is refused before anything is changed, what the answer
// says, and the line each change leaves in the log. That a change lands
// is tested end to end (test/e2e/writes-user-f.test.ts).

import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import * as z from "zod";
import { ActualError } from "../actual/errors.js";
import { budgetFormatFromPrefs } from "../actual/format.js";
import type {
  RulesReport,
  ScheduleNotChecked,
  Transaction,
} from "../actual/index.js";
import { ACCOUNTS, GROUPS, PAYEES, USD } from "../testing/budget.js";
import { KEY, PAYEE_ID, ROW_ID, setup } from "../testing/change-tool.js";
import { row } from "../testing/rows.js";
import { createTransaction, idOfRequest } from "./create-transaction.js";
import { createTransfer } from "./create-transfer.js";
import { type ChangeTool, defineChange } from "./define-change.js";
import { deleteTransaction } from "./delete-transaction.js";
import { moveBudgetedAmount } from "./move-budgeted-amount.js";
import { reconcileAccount } from "./reconcile-account.js";
import { centsOf } from "./transaction-input.js";
import { updateBudgetMonthAmounts } from "./update-budget-month-amounts.js";
import { updateTransaction } from "./update-transaction.js";
import { updateTransactionCategory } from "./update-transaction-category.js";
import { updateTransactionsCleared } from "./update-transactions-cleared.js";

describe("the hints of a change", () => {
  const hintsOf = (tool: ChangeTool) =>
    tool({
      budget: {
        read: () => Promise.reject(new Error("not opened")),
        edit: () => Promise.reject(new Error("not opened")),
      },
      log: { write: () => undefined },
    }).hints;

  it("are what each tool says of itself", () => {
    expect(hintsOf(createTransaction)).toMatchObject({
      destructiveHint: false,
      idempotentHint: true,
    });
    expect(hintsOf(createTransfer)).toMatchObject({
      destructiveHint: false,
      idempotentHint: true,
    });
    for (const tool of [
      updateTransactionCategory,
      updateTransactionsCleared,
      updateTransaction,
      deleteTransaction,
      updateBudgetMonthAmounts,
      moveBudgetedAmount,
    ]) {
      expect(hintsOf(tool)).toMatchObject({
        destructiveHint: true,
        idempotentHint: true,
      });
    }
  });

  it("says that reconciling again sets the date again", () => {
    expect(hintsOf(reconcileAccount)).toMatchObject({
      destructiveHint: true,
      idempotentHint: false,
    });
  });

  it("can say that a tool can't be repeated", () => {
    const once = defineChange({
      name: "create_note",
      title: "Add a note",
      description: "Adds a note.",
      input: z.strictObject({}),
      output: z.object({}),
      destructive: false,
      idempotent: false,
      repeat: { by: "request-key", key: () => "one" },
      run: async () => ({}),
    });
    expect(hintsOf(once).idempotentHint).toBe(false);
  });
});

const SPENT = {
  account: "account checking",
  date: "2026-12-20",
  amount: "12.5",
  direction: "out",
  requestKey: KEY,
};

describe("create_transaction", () => {
  it("finds what the names mean, and leaves out what wasn't said", async () => {
    const { call, created } = setup(createTransaction);
    const answer = await call({
      ...SPENT,
      payee: "corner market",
      category: "Food",
      notes: "bread",
      cleared: true,
    });
    await call({ ...SPENT, direction: "in" });
    expect(created).toEqual([
      {
        id: idOfRequest(KEY),
        accountId: "checking",
        date: "2026-12-20",
        amount: -1250,
        payee: { id: "p1" },
        categoryId: "food",
        notes: "bread",
        cleared: true,
        fillFromRules: true,
      },
      {
        id: idOfRequest(KEY),
        accountId: "checking",
        date: "2026-12-20",
        amount: 1250,
        payee: null,
        categoryId: null,
        notes: null,
        cleared: false,
        fillFromRules: true,
      },
    ]);
    expect(answer).toMatchObject({
      created: true,
      currency: { code: "USD" },
      transaction: {
        id: idOfRequest(KEY),
        amount: { cents: -1250 },
        account: "Account checking",
        payee: "Corner Market",
        category: "Food",
      },
    });
  });

  it("names a payee it made without reading anything after the change", async () => {
    let changed = false;
    const reading =
      <T>(value: T) =>
      async () => {
        if (changed) throw new Error("read after the change");
        return value;
      };
    const { call } = setup(createTransaction, {
      accounts: reading(ACCOUNTS),
      categoryGroups: reading(GROUPS),
      payees: reading(PAYEES),
      format: reading(USD),
      createTransaction: async ({ payee: _, ...rest }) => {
        changed = true;
        return {
          transaction: row({ ...rest, payeeId: PAYEE_ID }),
          schedule: null,
          scheduleNotChecked: null,
          parts: [],
          changed,
        };
      },
    });
    expect(await call({ ...SPENT, newPayee: " Book Shop " })).toMatchObject({
      transaction: { payee: "Book Shop" },
    });
  });

  it.each([
    "12,50",
    "1,000",
    "-5",
    "+5",
    "$5",
    "1.234",
    ".5",
    "5.",
    "1e3",
    "",
    " 5",
    "12345678901",
  ])("doesn't take the amount %j", (amount) => {
    const { accepts } = setup(createTransaction);
    expect(accepts({ ...SPENT, amount })).toBe(false);
  });

  it("takes no amount as a number: it wouldn't say if it is cents", () => {
    expect(setup(createTransaction).accepts({ ...SPENT, amount: 1250 })).toBe(
      false,
    );
  });

  it("needs a request key, and one that isn't a word", () => {
    const { accepts } = setup(createTransaction);
    const { requestKey: _, ...without } = SPENT;
    expect(accepts(without)).toBe(false);
    expect(accepts({ ...SPENT, requestKey: "coffee" })).toBe(false);
  });

  it.each(["2016-12-20", "2027-12-24", "0206-12-20"])(
    "refuses the day %s, without opening the budget",
    async (date) => {
      const { refused, opened } = setup(createTransaction);
      expect((await refused({ ...SPENT, date })).message).toMatch(/the year/);
      expect(opened()).toBe(0);
    },
  );

  it("takes the first and the last day it allows", async () => {
    const { call, created } = setup(createTransaction);
    await call({ ...SPENT, date: "2016-12-21" });
    await call({ ...SPENT, date: "2027-12-23" });
    expect(created).toHaveLength(2);
  });

  it.each<[string, Record<string, unknown>, string]>([
    ["an amount of 0", { amount: "0.00" }, "invalid-request"],
    ["both payees", { payee: "p1", newPayee: "Shop" }, "invalid-request"],
    ["an unknown account", { account: "Savings" }, "not-found"],
    ["an unknown payee", { payee: "Nobody" }, "not-found"],
    ["an unknown category", { category: "Yachts" }, "not-found"],
  ])("refuses %s, changing nothing", async (_, change, code) => {
    const { refused, created, logged } = setup(createTransaction);
    expect((await refused({ ...SPENT, ...change })).code).toBe(code);
    expect(created).toEqual([]);
    expect(logged).toEqual([]);
  });

  describe("a split", () => {
    const SPLIT = {
      ...SPENT,
      payee: "p1",
      splits: [
        { amount: "10", category: "Food", notes: "snacks" },
        { amount: "2.5", category: "pets" },
      ],
    };

    it("gives each part its cents, the way the whole goes, and an id of its own", async () => {
      const { call, created } = setup(createTransaction, {
        createTransaction: async (asked) => {
          created.push(asked);
          return {
            transaction: row({ id: asked.id, amount: asked.amount }),
            schedule: null,
            scheduleNotChecked: null,
            parts: (asked.parts ?? []).map((part) =>
              row({ ...part, parentId: asked.id }),
            ),
            changed: true,
          };
        },
      });
      const answer = await call(SPLIT);
      await call({ ...SPLIT, direction: "in" });
      expect(created[0]).toMatchObject({ amount: -1250, categoryId: null });
      expect(created[0]?.parts).toMatchObject([
        { amount: -1000, categoryId: "food", notes: "snacks" },
        { amount: -250, categoryId: "pets", notes: null },
      ]);
      expect(created[1]?.parts?.map(({ amount }) => amount)).toEqual([
        1000, 250,
      ]);
      const ids = created[0]?.parts?.map(({ id }) => id) ?? [];
      expect(new Set([idOfRequest(KEY), ...ids]).size).toBe(3);
      expect(created[1]?.parts?.map(({ id }) => id)).toEqual(ids);
      expect(answer).toMatchObject({
        transaction: { category: null },
        parts: [
          { category: "Food", split: { id: idOfRequest(KEY) } },
          { category: "Pets" },
        ],
      });
    });

    it("needs two parts at least, each with a category, and no payee of its own", () => {
      const { accepts } = setup(createTransaction);
      const [part] = SPLIT.splits;
      const withParts = (...splits: unknown[]) => accepts({ ...SPLIT, splits });
      expect(withParts(part, part)).toBe(true);
      expect(withParts(part)).toBe(false);
      expect(withParts(part, { amount: "2.5" })).toBe(false);
      expect(withParts(part, { ...part, payee: "Account card" })).toBe(false);
      expect(withParts(...Array(31).fill(part))).toBe(false);
    });
  });

  it("says which schedule it pays, or that none was looked for", async () => {
    const answering = (
      scheduleNotChecked: ScheduleNotChecked | null,
      name: string | null,
    ) =>
      setup(createTransaction, {
        createTransaction: async ({ id }) => ({
          transaction: row({ id }),
          parts: [],
          changed: true,
          schedule: scheduleNotChecked === null ? { id: "s1", name } : null,
          scheduleNotChecked,
        }),
      });
    for (const name of ["Rent", null]) {
      const linked = await answering(null, name).call(SPENT);
      expect(linked).toMatchObject({ schedule: { id: "s1", name } });
      expect(linked).not.toHaveProperty("scheduleNotChecked");
    }
    const failed = answering("failed", null);
    expect(await failed.call(SPENT)).toMatchObject({
      schedule: null,
      scheduleNotChecked: true,
    });
    // Why, for whoever runs the server.
    expect(failed.logged).toMatchObject([{ scheduleNotChecked: "failed" }]);
  });

  it("has the rules fill in what is left out, unless told not to", async () => {
    const { call, created } = setup(createTransaction);
    const answer = await call({ ...SPENT, applyRules: false });
    expect(created[0]).not.toHaveProperty("fillFromRules");
    for (const field of ["filledByRules", "leftOutOfRules", "rulesNotUsed"]) {
      expect(answer).not.toHaveProperty(field);
    }
  });

  it.each<[RulesReport, Record<string, unknown>]>([
    [{ filled: [], leftOut: [], notUsed: null }, {}],
    [
      { filled: ["category"], leftOut: ["amount", "notes"], notUsed: null },
      { filledByRules: ["category"], leftOutOfRules: ["amount", "notes"] },
    ],
    [{ filled: [], leftOut: [], notUsed: "split" }, { rulesNotUsed: "split" }],
  ])("says what the rules did: %j", async (rules, said) => {
    const { call, logged } = setup(createTransaction, {
      createTransaction: async ({ id }) => ({
        transaction: row({ id }),
        parts: [],
        changed: true,
        schedule: null,
        scheduleNotChecked: null,
        rules,
      }),
    });
    const {
      currency: _,
      created: __,
      transaction: ___,
      schedule: ____,
      ...rest
    } = await call(SPENT);
    expect(rest).toEqual(said);
    // Of the rules, the log has only the fixed word.
    const [{ rulesNotUsed, ...line } = { rulesNotUsed: undefined }] = logged;
    expect(rulesNotUsed ?? null).toBe(rules.notUsed);
    expect(JSON.stringify(line)).not.toMatch(/category|amount|notes/);
  });

  describe("a likely duplicate", () => {
    const there = (change: Partial<Transaction> = {}) => ({
      transactions: async () => [
        row({ id: "there-1", amount: -1250, payeeId: "p1", ...change }),
      ],
    });
    const again = { ...SPENT, payee: "p1" };

    it("is refused, and looked for on that day and account only", async () => {
      const ranges: unknown[] = [];
      const { refused, created } = setup(createTransaction, {
        transactions: async (range) => {
          ranges.push(range);
          return there().transactions();
        },
      });
      const { code, message } = await refused(again);
      expect(code).toBe("possible-duplicate");
      expect(message).toContain("the id there-1:");
      expect(created).toEqual([]);
      expect(ranges).toEqual([
        {
          start: "2026-12-20",
          end: "2026-12-20",
          accountId: "checking",
          whole: true,
        },
      ]);
    });

    it("is added once the call says it is another one", async () => {
      const { call, created } = setup(createTransaction, there());
      await call({ ...again, allowDuplicate: true });
      expect(created).toHaveLength(1);
    });

    it.each<[string, Partial<Transaction>]>([
      ["another amount", { amount: -1251 }],
      ["money in", { amount: 1250 }],
      ["another payee", { payeeId: "p2" }],
      ["no payee", { payeeId: null }],
    ])("isn't one with %s", async (_, change) => {
      const { call, created } = setup(createTransaction, there(change));
      await call(again);
      expect(created).toHaveLength(1);
    });

    it("isn't a repeat of the same request", async () => {
      const { call, created } = setup(
        createTransaction,
        there({ id: idOfRequest(KEY) }),
      );
      await call(again);
      expect(created).toHaveLength(1);
    });
  });
});

describe("idOfRequest", () => {
  it("is a UUID, the same for the same key and another for another", () => {
    const id = idOfRequest(KEY);
    expect(id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(idOfRequest(KEY)).toBe(id);
    expect(idOfRequest(`${KEY}2`)).not.toBe(id);
  });
});

describe("centsOf", () => {
  const JPY = budgetFormatFromPrefs({ defaultCurrencyCode: "JPY" });

  it.each<[string, number]>([
    ["12.50", 1250],
    ["12.5", 1250],
    ["12.05", 1205],
    ["1000", 100_000],
    ["0.01", 1],
    ["1.10", 110],
    ["9999999999.99", 999_999_999_999],
  ])("writes %s exactly", (amount, cents) => {
    expect(centsOf(amount, "in", USD)).toBe(cents);
    expect(centsOf(amount, "out", USD)).toBe(-cents);
  });

  it("stores a currency without decimals in hundredths too, and refuses decimals", () => {
    expect(centsOf("715", "out", JPY)).toBe(-71_500);
    expect(centsOf("715.00", "out", JPY)).toBe(-71_500);
    expect(() => centsOf("7.15", "out", JPY)).toThrow(/no decimals/);
  });
});

describe("update_transaction_category", () => {
  const ASKED = {
    transactionId: ROW_ID,
    category: "food",
    currentCategory: "Clubs",
  };

  it("replaces the category named, and answers what it was", async () => {
    const { call, categorized } = setup(updateTransactionCategory);
    expect(await call(ASKED)).toMatchObject({
      changed: true,
      previousCategory: { id: "clubs", name: "Clubs" },
      transaction: { id: ROW_ID, category: "Food" },
    });
    expect(categorized).toEqual([
      { transactionId: ROW_ID, from: "clubs", to: "food" },
    ]);
  });

  it("says that it changed nothing when it was so already", async () => {
    const { call, logged } = setup(updateTransactionCategory, {
      setCategory: async () => ({
        transaction: row({ id: ROW_ID, categoryId: "food" }),
        changed: false,
      }),
    });
    expect(await call(ASKED)).toMatchObject({
      changed: false,
      previousCategory: { name: "Food" },
    });
    expect(logged).toEqual([]);
  });

  it("must be told both categories, null for none", async () => {
    const { accepts, call, categorized } = setup(updateTransactionCategory);
    const { currentCategory: _, ...without } = ASKED;
    expect(accepts(without)).toBe(false);
    await call({ ...ASKED, category: null });
    await call({ ...ASKED, currentCategory: null });
    expect(categorized.map(({ from, to }) => [from, to])).toEqual([
      ["clubs", null],
      [null, "food"],
    ]);
  });
});

describe("the log of a change", () => {
  it("has the tool and the ids, a payee made too, and nothing asked", async () => {
    const { call, logged } = setup(createTransaction);
    await call({ ...SPENT, newPayee: "Book Shop", notes: "a gift" });
    await call(SPENT);
    const line = {
      level: "info",
      event: "write",
      tool: "create_transaction",
      outcome: "ok",
    };
    expect(logged).toEqual([
      { ...line, ids: [idOfRequest(KEY), PAYEE_ID] },
      { ...line, ids: [idOfRequest(KEY)] },
    ]);
  });

  it("warns of one that Actual didn't confirm", async () => {
    const { refused, logged } = setup(updateTransactionCategory, {
      setCategory: () => Promise.reject(new ActualError("write-unconfirmed")),
    });
    const { code } = await refused({
      transactionId: ROW_ID,
      category: "food",
      currentCategory: null,
    });
    expect(code).toBe("write-unconfirmed");
    expect(logged).toEqual([
      {
        level: "warn",
        event: "write",
        tool: "update_transaction_category",
        outcome: "failed",
        code,
        ids: [ROW_ID],
      },
    ]);
  });

  it("has no line for one that was refused, and nothing of an id that is text and may be no row's", async () => {
    const asked = {
      transactionId: "the rent of March",
      category: "food",
      currentCategory: null,
    };
    const refusing = setup(updateTransactionCategory, {
      setCategory: () => Promise.reject(new ActualError("not-found")),
    });
    await refusing.refused(asked);
    expect(refusing.logged).toEqual([]);
    const cut = setup(updateTransactionCategory, {
      setCategory: () => Promise.reject(new ActualError("write-unconfirmed")),
    });
    await cut.refused(asked);
    expect(cut.logged).toEqual([
      expect.objectContaining({ outcome: "failed", ids: ["not-a-uuid"] }),
    ]);
  });

  it("has the hash of a changed row's id that isn't a UUID", async () => {
    const { call, logged } = setup(updateTransactionCategory);
    await call({
      transactionId: "imported-7",
      category: "food",
      currentCategory: null,
    });
    const hash = createHash("sha256").update("imported-7").digest("hex");
    expect(logged).toEqual([
      expect.objectContaining({ outcome: "ok", ids: [`sha256:${hash}`] }),
    ]);
  });
});
