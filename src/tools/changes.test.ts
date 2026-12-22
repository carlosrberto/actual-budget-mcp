// The two tools that change the budget, over a fake one: what an argument
// becomes, what is refused before anything is changed, what the answer
// says, and the line each change leaves in the log. That a change lands
// is tested end to end (test/e2e/writes.test.ts).

import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import * as z from "zod";
import { ActualError } from "../actual/errors.js";
import { budgetFormatFromPrefs } from "../actual/format.js";
import type {
  BudgetEditor,
  CategoryChange,
  NewTransaction,
  Transaction,
} from "../actual/index.js";
import type { LogEntry } from "../log/index.js";
import { ACCOUNTS, GROUPS, PAYEES, USD } from "../testing/budget.js";
import { fakeEditor } from "../testing/fake-reader.js";
import { row } from "../testing/rows.js";
import { budgetAccess, editAccess } from "./budget-access.js";
import { createTransaction, idOfRequest } from "./create-transaction.js";
import { type ChangeTool, defineChange } from "./define-change.js";
import { centsOf } from "./transaction-input.js";
import { ToolFailure } from "./types.js";
import { updateTransactionCategory } from "./update-transaction-category.js";

describe("the hints of a change", () => {
  const hintsOf = (tool: ChangeTool) =>
    tool({
      budget: { edit: () => Promise.reject(new Error("not opened")) },
      log: { write: () => undefined },
    }).hints;

  it("are what each tool says of itself", () => {
    expect(hintsOf(createTransaction)).toMatchObject({
      destructiveHint: false,
      idempotentHint: true,
    });
    expect(hintsOf(updateTransactionCategory)).toMatchObject({
      destructiveHint: true,
      idempotentHint: true,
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
      run: async () => ({}),
    });
    expect(hintsOf(once).idempotentHint).toBe(false);
  });
});

const TODAY = "2026-12-22";
const KEY = "a-key-for-this-one";
const PAYEE_ID = "0b2d6c1e-6f0a-4c39-9d5e-2f6f2a3b4c5d";
const ROW_ID = "7c9e6679-7425-40de-944b-e07fc1f90ae7";

function setup(tool: ChangeTool, given: Partial<BudgetEditor> = {}) {
  const logged: LogEntry[] = [];
  const created: NewTransaction[] = [];
  const categorized: CategoryChange[] = [];
  let opened = 0;
  const editor = fakeEditor({
    accounts: async () => ACCOUNTS,
    categoryGroups: async () => GROUPS,
    payees: async () => PAYEES,
    format: async () => USD,
    transactions: async () => [],
    createTransaction: async (asked) => {
      created.push(asked);
      const { payee, ...rest } = asked;
      const payeeId =
        payee === null ? null : "id" in payee ? payee.id : PAYEE_ID;
      return { transaction: row({ ...rest, payeeId }), changed: true };
    },
    setCategory: async (asked) => {
      categorized.push(asked);
      return {
        transaction: row({ id: asked.transactionId, categoryId: asked.to }),
        changed: true,
      };
    },
    ...given,
  });
  const source = {
    open: () => Promise.reject(new Error("opened for reading")),
    openToEdit: async () => {
      opened += 1;
      return editor;
    },
    dispose: () => undefined,
  };
  const made = tool({
    budget: editAccess(source),
    log: { write: (entry) => logged.push(entry) },
  });
  const call = async (args: Record<string, unknown>) =>
    (await made.run(made.input.parse(args), {
      budget: budgetAccess(source),
      today: () => TODAY,
    })) as Record<string, unknown>;
  const refused = async (args: Record<string, unknown>) => {
    const thrown = await call(args).then(
      () => undefined,
      (error: unknown) => error,
    );
    expect(thrown).toBeInstanceOf(ToolFailure);
    return thrown as ToolFailure;
  };
  return {
    call,
    refused,
    logged,
    created,
    categorized,
    opened: () => opened,
    accepts: (args: unknown) => made.input.safeParse(args).success,
  };
}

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
        return { transaction: row({ ...rest, payeeId: PAYEE_ID }), changed };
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
