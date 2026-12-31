// The changes over a fake library and a fake copy: exactly what is asked
// of the library, and what a failure is called before and after the
// change was sent. That the library does it is tested end to end
// (test/e2e/writes-user-f.test.ts).

import type * as api from "@actual-app/api";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fromWire, toWire } from "../principals/protocol.js";
import { ACCOUNTS, GROUPS, PAYEES } from "../testing/budget.js";
import { RULE } from "../testing/change-tool.js";
import { MONTH, month } from "../testing/months.js";
import { row } from "../testing/rows.js";
import type { BudgetChanges } from "./change-kinds/index.js";
import { createChanges } from "./changes.js";
import { ActualError } from "./errors.js";
import type { AccountRows, MarkedRow } from "./reconcile-rules.js";
import type {
  CategoryGroup,
  NewTransaction,
  NewTransfer,
  Payee,
  TransactionUpdate,
} from "./types.js";
import type { StoredRow } from "./write-rules.js";

type Library = Awaited<ReturnType<typeof api.init>>;

const { budget } = vi.hoisted(() => ({
  budget: { payees: [] as readonly Payee[] },
}));
const { readTransaction, readParts, dead } = vi.hoisted(() => ({
  readTransaction: vi.fn(),
  readParts: vi.fn(),
  /** What a query for deleted rows finds. */
  dead: { rows: [] as unknown[], id: "", asked: "" },
}));
const { readAccountRows, readSplitParts } = vi.hoisted(() => ({
  readAccountRows: vi.fn(),
  readSplitParts: vi.fn(),
}));
const { findSchedule, readScheduleOf, whyNotChecked } = vi.hoisted(() => ({
  findSchedule: vi.fn(),
  whyNotChecked: vi.fn(),
  readScheduleOf: vi.fn(),
}));
const { lists } = vi.hoisted(() => ({
  lists: { groups: [] as readonly CategoryGroup[] },
}));
const {
  countPercentagesNamed,
  countRulesNaming,
  readCategoryUse,
  readBudgetedByMonth,
} = vi.hoisted(() => ({
  countRulesNaming: vi.fn(),
  countPercentagesNamed: vi.fn(),
  readCategoryUse: vi.fn(),
  readBudgetedByMonth: vi.fn(),
}));
vi.mock("./category-use.js", () => ({
  countPercentagesNamed,
  countRulesNaming,
  readCategoryUse,
  readBudgetedByMonth,
}));
const { readKnownRules } = vi.hoisted(() => ({ readKnownRules: vi.fn() }));
vi.mock("./rules.js", () => ({
  readKnownRules,
  ruleWasDeleted: async () => false,
}));
vi.mock("./payee-use.js", () => ({
  readPayeeUse: async (ids: readonly string[]) =>
    ids.map((id) => ({ id, transactions: 0 })),
}));
const { readBudgetMonth } = vi.hoisted(() => ({ readBudgetMonth: vi.fn() }));
vi.mock("./budget-months.js", () => ({ readBudgetMonth }));
const { openRules } = vi.hoisted(() => ({ openRules: vi.fn() }));
vi.mock("./rules-run.js", () => ({ openRules }));
vi.mock("./schedule-link.js", async (original) => ({
  scheduleFrom: (await original<typeof import("./schedule-link.js")>())
    .scheduleFrom,
  findSchedule,
  readScheduleOf,
  whyNotChecked,
}));
vi.mock("./transactions.js", () => ({ readTransaction, readParts }));
vi.mock("./reconciliation.js", () => ({ readAccountRows, readSplitParts }));
vi.mock("./categories.js", () => ({
  readDeletedCategories: async () => [],
  readDeletedCategoryGroups: async () => [],
  readDeletedPayees: async () => [],
  readCategoryGroups: async () => lists.groups,
  readPayees: async () => budget.payees,
}));
vi.mock("@actual-app/api", () => {
  const query = {
    filter: ({ id }: { id: string }) => {
      dead.asked = id;
      return query;
    },
    serialize: () => ({ filterExpressions: [] }),
    unfilter: () => query,
    withDead: () => query,
    select: () => query,
    options: () => query,
  };
  return {
    q: () => query,
    aqlQuery: async () => ({
      data: dead.id === "" || dead.id === dead.asked ? dead.rows : [],
    }),
    getPreferences: async () => ({ defaultCurrencyCode: "USD" }),
    getAccounts: async () =>
      ACCOUNTS.map(({ id, offBudget, closed }) => ({
        id,
        offbudget: offBudget,
        closed,
      })),
  };
});

const ID = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
const NEW: NewTransaction = {
  id: ID,
  accountId: "checking",
  date: "2026-12-01",
  amount: -1250,
  payee: { id: "p1" },
  categoryId: "food",
  notes: "bread",
  cleared: true,
};

const FOOD = { name: "Food", groupId: "daily", hidden: false };

const stored = (change = {}): StoredRow => ({
  transaction: row({ id: ID, ...change }),
});

function setup(
  deliver: () => Promise<void> = async () => undefined,
  answer: () => unknown = () => undefined,
) {
  const sent: unknown[] = [];
  const library = {
    on: () => undefined,
    send: async (name: string, args: unknown) => {
      sent.push([name, args]);
      return name === "payee-create" ? "made-payee" : answer();
    },
  } as unknown as Library;
  return { changes: createChanges(library, deliver), sent };
}

/** What each read of the transaction finds, in order. */
function finding(...rows: (StoredRow | null | Error)[]) {
  readTransaction.mockReset();
  for (const found of rows) {
    if (found instanceof Error) readTransaction.mockRejectedValueOnce(found);
    else readTransaction.mockResolvedValueOnce(found);
  }
}

beforeEach(() => {
  budget.payees = PAYEES;
  lists.groups = GROUPS;
  finding();
  readParts.mockReset().mockResolvedValue([]);
  findSchedule
    .mockReset()
    .mockResolvedValue({ scheduleId: null, notChecked: null });
  whyNotChecked.mockReset().mockResolvedValue(null);
  readScheduleOf.mockReset().mockResolvedValue(null);
  dead.rows = [];
  dead.id = "";
});

describe("what is asked of Actual's library", () => {
  // Whole messages: `learnCategories` would make rules, and `runTransfers`
  // (on unless said) would touch other rows.
  it("adds the row as given, and nothing else", async () => {
    finding(null, stored());
    const { changes, sent } = setup();
    await changes.createTransaction(NEW);
    expect(sent).toEqual([
      [
        "transactions-batch-update",
        {
          added: [
            {
              id: ID,
              account: "checking",
              date: "2026-12-01",
              amount: -1250,
              cleared: true,
              payee: "p1",
              category: "food",
              notes: "bread",
            },
          ],
          runTransfers: false,
        },
      ],
    ]);
  });

  it("makes a new payee first, and leaves out what wasn't given", async () => {
    finding(null, stored());
    const { changes, sent } = setup();
    await changes.createTransaction({
      ...NEW,
      payee: { newName: "Book Shop" },
      categoryId: null,
      notes: null,
    });
    expect(sent).toEqual([
      ["payee-create", { name: "Book Shop" }],
      [
        "transactions-batch-update",
        {
          added: [
            {
              id: ID,
              account: "checking",
              date: "2026-12-01",
              amount: -1250,
              cleared: true,
              payee: "made-payee",
            },
          ],
          runTransfers: false,
        },
      ],
    ]);
  });

  it("sets each budgeted amount, or moves one, and nothing else", async () => {
    readBudgetMonth
      .mockReset()
      .mockResolvedValueOnce(month({ food: 100 }))
      .mockResolvedValueOnce(month({ food: 300, pets: 50 }));
    const set = setup();
    await set.changes.setBudgeted({
      month: MONTH,
      categories: [
        { categoryId: "food", current: 100, amount: 300 },
        { categoryId: "pets", current: 0, amount: 50 },
      ],
    });
    expect(set.sent).toEqual([
      ["budget/budget-amount", { category: "food", month: MONTH, amount: 300 }],
      ["budget/budget-amount", { category: "pets", month: MONTH, amount: 50 }],
    ]);
    readBudgetMonth
      .mockResolvedValueOnce(month({ food: 100 }))
      .mockResolvedValueOnce(month({ food: 30, pets: 70 }));
    const move = setup();
    await move.changes.moveBudgeted({
      month: MONTH,
      fromId: "food",
      toId: "pets",
      amount: 70,
      fromBudgeted: 100,
      toBudgeted: 0,
    });
    expect(move.sent).toEqual([
      [
        "budget/transfer-category",
        {
          month: MONTH,
          amount: 70,
          from: "food",
          to: "pets",
          currencyCode: "USD",
        },
      ],
    ]);
  });

  it("changes a category's fields alone, and moves it before another", async () => {
    const { changes, sent } = setup();
    const food = { categoryId: "food", current: FOOD };
    // The fake library moves nothing: the copy never has it there.
    await expect(
      changes.updateCategory({
        ...food,
        to: { name: "Meals", groupId: "past", position: "start" },
      }),
    ).rejects.toMatchObject({ code: "actual-error" });
    expect(sent.slice(0, 2)).toEqual([
      ["category-update", { id: "food", name: "Meals" }],
      ["category-move", { id: "food", groupId: "past", targetId: "clubs" }],
    ]);
  });

  it("creates a category with its group's income flag", async () => {
    const { changes, sent } = setup();
    // The fake library makes none, so it isn't there afterwards.
    await expect(
      changes.createCategory({
        name: "Bonus",
        groupId: "in",
        hidden: true,
        position: null,
      }),
    ).rejects.toMatchObject({ code: "write-unconfirmed" });
    expect(sent).toEqual([
      [
        "category-create",
        { name: "Bonus", groupId: "in", hidden: true, isIncome: true },
      ],
    ]);
  });

  it.each([
    [null, {}],
    ["clubs", { transferId: "clubs" }],
  ])(
    "deletes a category, with what it has going to %s",
    async (transferToId, transfer) => {
      readCategoryUse.mockResolvedValue({
        transactions: 0,
        budgeted: new Map(),
        rules: 0,
        automations: 0,
        percentagesOfIt: 0,
        note: null,
      });
      readBudgetedByMonth.mockResolvedValue(new Map());
      const { changes, sent } = setup();
      await expect(
        changes.deleteCategory({
          categoryId: "food",
          current: FOOD,
          transferToId,
          deleteAutomations: false,
        }),
      ).rejects.toMatchObject({ code: "write-unconfirmed" });
      expect(sent).toEqual([["category-delete", { id: "food", ...transfer }]]);
    },
  );

  it("sends each change of a group as its own message", async () => {
    const past = { name: "Past", hidden: true };
    lists.groups = GROUPS.map((group) =>
      group.id === "past" ? { ...group, categories: [] } : group,
    );
    countRulesNaming.mockResolvedValue(0);
    const first = setup();
    // The fake library changes nothing, so none is there afterwards.
    await expect(
      first.changes.createCategoryGroup({
        name: "Trips",
        hidden: false,
        position: null,
      }),
    ).rejects.toMatchObject({ code: "write-unconfirmed" });
    expect(first.sent).toEqual([
      ["category-group-create", { name: "Trips", hidden: false }],
    ]);
    const second = setup();
    await expect(
      second.changes.updateCategoryGroup({
        groupId: "past",
        current: past,
        to: { hidden: false, position: "start" },
      }),
    ).rejects.toMatchObject({ code: "actual-error" });
    expect(second.sent.slice(0, 2)).toEqual([
      ["category-group-update", { id: "past", hidden: false }],
      ["category-group-move", { id: "past", targetId: "daily" }],
    ]);
    const third = setup();
    await expect(
      third.changes.deleteCategoryGroup({ groupId: "past", current: past }),
    ).rejects.toMatchObject({ code: "write-unconfirmed" });
    expect(third.sent).toEqual([["category-group-delete", { id: "past" }]]);
  });

  it("sends each change of a rule as its own message, whole", async () => {
    const stored = {
      id: RULE.id,
      stage: null,
      conditionsOp: "and",
      conditions: [{ field: "payee", op: "is", value: "p1", type: "id" }],
      actions: [{ field: "category", op: "set", value: "food" }],
    };
    readKnownRules.mockResolvedValue([{ stored, rule: RULE }]);
    const { id: ruleId, text: current } = RULE;
    const answers: unknown[] = [];
    const over = () => setup(undefined, () => answers.shift());
    const added = over();
    const asked = {
      stage: "pre",
      conditionsOp: "or",
      conditions: [
        { field: "amount", op: "gt", value: 5, direction: "out" },
        { field: "notes", op: "contains", value: "tea", direction: null },
      ],
      actions: [{ does: "append-notes", value: "!" }],
    } as const;
    answers.push({ id: "made" });
    // The fake library changes nothing, so it isn't there afterwards.
    await expect(added.changes.createRule(asked)).rejects.toMatchObject({
      code: "write-unconfirmed",
    });
    expect(added.sent).toEqual([
      [
        "rule-add",
        {
          stage: "pre",
          conditionsOp: "or",
          conditions: [
            {
              field: "amount",
              op: "gt",
              value: 5,
              options: { outflow: true },
            },
            { field: "notes", op: "contains", value: "tea" },
          ],
          actions: [{ op: "append-notes", value: "!" }],
        },
      ],
    ]);
    const changed = over();
    answers.push({});
    const to = { stage: "post" } as const;
    await expect(
      changed.changes.updateRule({ ruleId, current, to }),
    ).rejects.toMatchObject({ code: "write-unconfirmed" });
    expect(changed.sent).toEqual([
      ["rule-update", { ...stored, stage: "post" }],
    ]);
    const deleted = over();
    answers.push(true);
    await expect(
      deleted.changes.deleteRule({ ruleId, current }),
    ).rejects.toMatchObject({ code: "write-unconfirmed" });
    expect(deleted.sent).toEqual([["rule-delete", ruleId]]);
  });

  it("merges payees in one message, and sends nothing if none moved", async () => {
    const deliver = vi.fn(async () => undefined);
    const { changes, sent } = setup(deliver);
    // The fake library changes nothing, as Actual for an account's payee.
    await expect(
      changes.mergePayees({
        keepId: "p2",
        mergeIds: ["p1"],
        transactionCount: 0,
      }),
    ).rejects.toMatchObject({ code: "actual-error" });
    expect(sent).toEqual([
      ["payees-merge", { targetId: "p2", mergeIds: ["p1"] }],
    ]);
    expect(deliver).not.toHaveBeenCalled();
  });

  it("sends nothing on when Actual takes no such rule, or won't delete it", async () => {
    readKnownRules.mockResolvedValue([{ stored: {}, rule: RULE }]);
    const { id: ruleId, text: current } = RULE;
    const deliver = vi.fn(async () => undefined);
    const refused = { code: "actual-error" };
    const invalid = setup(deliver, () => ({ error: {} }));
    const to = { stage: "post" } as const;
    await expect(
      invalid.changes.updateRule({ ruleId, current, to }),
    ).rejects.toMatchObject(refused);
    const kept = setup(deliver, () => false);
    await expect(
      kept.changes.deleteRule({ ruleId, current }),
    ).rejects.toMatchObject(refused);
    expect(deliver).not.toHaveBeenCalled();
  });

  it("sends nothing when one of several amounts can't be written", async () => {
    readBudgetMonth.mockReset().mockResolvedValue(month({ food: 100 }));
    const deliver = vi.fn(async () => undefined);
    let writes = 0;
    const library = {
      on: () => undefined,
      send: async () => {
        writes += 1;
        if (writes === 2) throw new Error("broken");
      },
    } as unknown as Library;
    await expect(
      createChanges(library, deliver).setBudgeted({
        month: MONTH,
        categories: [
          { categoryId: "food", current: 100, amount: 300 },
          { categoryId: "pets", current: 0, amount: 50 },
        ],
      }),
    ).rejects.toMatchObject({ code: "actual-error" });
    expect(writes).toBe(2);
    expect(deliver).not.toHaveBeenCalled();
  });

  it("changes the category alone", async () => {
    finding(stored(), stored({ categoryId: "food" }));
    const { changes, sent } = setup();
    await changes.setCategory({ transactionId: ID, from: null, to: "food" });
    expect(sent).toEqual([
      [
        "transactions-batch-update",
        { updated: [{ id: ID, category: "food" }], runTransfers: false },
      ],
    ]);
  });
});

describe("a split", () => {
  const part = (id: string, amount: number, categoryId: string) => ({
    id: `7c9e6679-7425-40de-944b-e07fc1f90a${id}`,
    amount,
    categoryId,
    notes: null,
  });
  const SPLIT: NewTransaction = {
    ...NEW,
    categoryId: null,
    parts: [part("01", -1000, "food"), part("02", -250, "pets")],
  };
  const rows = SPLIT.parts?.map((p) => row({ ...p, parentId: ID })) ?? [];

  it("goes in one message with its parts, and is answered with them", async () => {
    finding(null, stored());
    readParts.mockResolvedValue(rows);
    const { changes, sent } = setup();
    expect((await changes.createTransaction(SPLIT)).parts).toEqual(rows);
    // The rules see the whole alone, as a plain row.
    const [ruled] = findSchedule.mock.calls.map((call) => call[1]);
    expect(ruled).toEqual([expect.objectContaining({ id: ID, amount: -1250 })]);
    expect(ruled[0]).not.toHaveProperty("is_parent");
    expect(sent).toEqual([
      [
        "transactions-batch-update",
        {
          added: [
            expect.objectContaining({ id: ID, is_parent: true }),
            expect.objectContaining({ parent_id: ID, amount: -1000 }),
            expect.objectContaining({ parent_id: ID, amount: -250 }),
          ],
          runTransfers: false,
        },
      ],
    ]);
  });

  it("is write-unconfirmed when a part isn't read back", async () => {
    const [first] = rows;
    for (const found of [[first], new Error("broken")]) {
      finding(null, stored());
      if (found instanceof Error) readParts.mockRejectedValue(found);
      else readParts.mockResolvedValue(found);
      await expect(
        setup().changes.createTransaction(SPLIT),
      ).rejects.toMatchObject({ code: "write-unconfirmed" });
    }
  });
});

describe("a transfer", () => {
  const OTHER = ID.replace("7c", "8c");
  const MOVE: NewTransfer = {
    fromId: ID,
    toId: OTHER,
    fromAccountId: "checking",
    toAccountId: "card",
    date: "2026-12-01",
    amount: 5000,
    categoryId: null,
    notes: null,
    cleared: false,
  };
  const side = (from: boolean) => ({
    transaction: row({
      id: from ? ID : OTHER,
      transferId: from ? OTHER : ID,
      accountId: from ? "checking" : "card",
      transferAccountId: from ? "card" : "checking",
      amount: from ? -5000 : 5000,
      date: MOVE.date,
      cleared: false,
    }),
  });
  // The fake budget has a payee for one account only.
  const payees = [
    ...PAYEES,
    { id: "p4", name: "Account checking", transferAccountId: "checking" },
  ];
  beforeEach(() => {
    budget.payees = payees;
  });

  it("goes in one message with both sides, and is answered with them", async () => {
    finding(null, null, side(true), side(false));
    const { changes, sent } = setup();
    expect(await changes.createTransfer(MOVE)).toEqual({
      from: expect.objectContaining({ id: ID }),
      to: expect.objectContaining({ id: OTHER }),
      changed: true,
      schedule: null,
      scheduleNotChecked: null,
    });
    expect(sent).toEqual([
      [
        "transactions-batch-update",
        {
          added: [
            expect.objectContaining({ id: ID, transfer_id: OTHER }),
            expect.objectContaining({ id: OTHER, transfer_id: ID }),
          ],
          runTransfers: false,
        },
      ],
    ]);
  });

  it("answers a repeat with the first one, and sends nothing for one changed, half there or deleted", async () => {
    const { changes, sent } = setup();
    for (const why of [null, "split"]) {
      finding(side(true), side(false));
      whyNotChecked.mockResolvedValue(why);
      expect(await changes.createTransfer(MOVE)).toMatchObject({
        changed: false,
        scheduleNotChecked: why,
      });
    }
    expect(whyNotChecked.mock.calls[0]?.[1]).toMatchObject([
      { id: ID, amount: -5000 },
      { id: OTHER, amount: 5000 },
    ]);
    finding(side(true), side(false));
    await expect(
      changes.createTransfer({ ...MOVE, amount: 5001 }),
    ).rejects.toThrow(/used for a different/);
    finding(side(true), null);
    await expect(changes.createTransfer(MOVE)).rejects.toThrow(
      /used for a different/,
    );
    dead.rows = [{ tombstone: true }];
    // Either side: the one there, or the one deleted, may be any.
    for (const [gone, ...found] of [
      [ID, null, side(false)],
      [OTHER, side(true), null],
    ] as const) {
      dead.id = gone;
      finding(...found);
      await expect(changes.createTransfer(MOVE)).rejects.toThrow(
        /deleted since/,
      );
    }
    expect(sent).toEqual([]);
  });

  it("is write-unconfirmed when a side isn't read back", async () => {
    finding(null, null, side(true), null);
    await expect(setup().changes.createTransfer(MOVE)).rejects.toMatchObject({
      code: "write-unconfirmed",
    });
  });
});

describe("the schedule it pays", () => {
  const RENT = { id: "s1", name: "Rent" };
  const addedBy = (sent: unknown[]) =>
    (sent.at(-1) as [string, { added: Record<string, unknown>[] }])[1].added;

  it("is on the row sent, and in the answer as stored", async () => {
    finding(null, stored());
    findSchedule.mockResolvedValue({ scheduleId: "s1", notChecked: null });
    readScheduleOf.mockResolvedValue(RENT);
    const { changes, sent } = setup();
    expect(await changes.createTransaction(NEW)).toMatchObject({
      schedule: RENT,
      scheduleNotChecked: null,
    });
    expect(addedBy(sent)).toEqual([
      expect.objectContaining({ id: ID, category: "food", schedule: "s1" }),
    ]);
  });

  it("is looked for with a payee just made, by its id", async () => {
    finding(null, stored());
    await setup().changes.createTransaction({
      ...NEW,
      payee: { newName: "Book Shop" },
    });
    expect(findSchedule.mock.calls[0]?.[1]).toMatchObject([
      { payee: "made-payee" },
    ]);
  });

  it("says when none was looked for", async () => {
    finding(null, stored());
    findSchedule.mockResolvedValue({ scheduleId: null, notChecked: "failed" });
    expect(await setup().changes.createTransaction(NEW)).toMatchObject({
      schedule: null,
      scheduleNotChecked: "failed",
    });
  });

  it("sends nothing when looking for it fails", async () => {
    finding(null);
    findSchedule.mockRejectedValue(new ActualError("actual-error"));
    const deliver = vi.fn(async () => undefined);
    const { changes, sent } = setup(deliver);
    await expect(changes.createTransaction(NEW)).rejects.toMatchObject({
      code: "actual-error",
    });
    expect(sent).toEqual([]);
    expect(deliver).not.toHaveBeenCalled();
  });

  it("is write-unconfirmed when it can't be read back", async () => {
    finding(null, stored());
    readScheduleOf.mockRejectedValue(new Error("broken"));
    await expect(setup().changes.createTransaction(NEW)).rejects.toMatchObject({
      code: "write-unconfirmed",
    });
  });

  it("of a repeat is the stored one: no rule is run again", async () => {
    finding(stored({ ...NEW, payeeId: "p1" }));
    readScheduleOf.mockResolvedValue(RENT);
    whyNotChecked.mockResolvedValue("may-make-payee");
    expect(await setup().changes.createTransaction(NEW)).toMatchObject({
      changed: false,
      schedule: RENT,
      scheduleNotChecked: null,
    });
    expect(whyNotChecked).not.toHaveBeenCalled();
    expect(findSchedule).not.toHaveBeenCalled();
  });

  it.each([null, "failed"])(
    "of a repeat without one says whether it could be looked for (%s)",
    async (why) => {
      finding(stored({ ...NEW, payeeId: "p1" }), null);
      whyNotChecked.mockResolvedValue(why);
      const { changes, sent } = setup();
      expect(await changes.createTransaction(NEW)).toMatchObject({
        changed: false,
        schedule: null,
        scheduleNotChecked: why,
      });
      // Asked of the row as it was first added.
      expect(whyNotChecked.mock.calls[0]?.[1]).toEqual([
        expect.objectContaining({ id: ID, payee: "p1", amount: -1250 }),
      ]);
      // The rules ran in this copy: no change may be sent from it.
      await expect(
        changes.createTransaction({ ...NEW, id: ID.replace("7c", "8c") }),
      ).rejects.toMatchObject({ code: "invalid-request" });
      expect(sent).toEqual([]);
    },
  );
});

describe("what the rules fill in", () => {
  const ASKED = { ...NEW, categoryId: null, fillFromRules: true } as const;
  const rules = (change = {}) => ({
    linkSchedules: true,
    run: vi.fn(async (asked: object) => ({
      ruled: { ...asked, category: "food", schedule: "s1" },
    })),
    madePayee: () => false,
    checkMadeNoPayee: () => undefined,
    ...change,
  });

  it("is sent with the row, and its schedule, from one run of them", async () => {
    finding(null, stored());
    const opened = rules();
    openRules.mockResolvedValue(opened);
    const { changes, sent } = setup();
    expect(await changes.createTransaction(ASKED)).toMatchObject({
      rules: { filled: ["category"], leftOut: [], notUsed: null },
    });
    expect(sent).toEqual([
      [
        "transactions-batch-update",
        {
          added: [
            expect.objectContaining({
              category: "food",
              notes: "bread",
              schedule: "s1",
            }),
          ],
          runTransfers: false,
        },
      ],
    ]);
    expect(opened.run).toHaveBeenCalledTimes(1);
    expect(findSchedule).not.toHaveBeenCalled();
  });

  it("doesn't warn of a schedule when no rule links one", async () => {
    finding(null, stored());
    const run = async () => ({ notRun: "failed" });
    openRules.mockResolvedValue(rules({ run, linkSchedules: false }));
    expect(await setup().changes.createTransaction(ASKED)).toMatchObject({
      scheduleNotChecked: null,
      rules: { notUsed: "failed" },
    });
  });

  it("sends nothing when they made a payee", async () => {
    finding(null);
    const checkMadeNoPayee = () => {
      throw new ActualError("actual-error");
    };
    openRules.mockResolvedValue(rules({ checkMadeNoPayee }));
    const deliver = vi.fn(async () => undefined);
    const { changes, sent } = setup(deliver);
    await expect(changes.createTransaction(ASKED)).rejects.toMatchObject({
      code: "actual-error",
    });
    expect(sent).toEqual([]);
    expect(deliver).not.toHaveBeenCalled();
  });

  it("is said again to a repeat, after which the copy takes no change", async () => {
    const there = stored({ ...NEW, payeeId: "p1" });
    finding(there, there, null);
    openRules.mockResolvedValueOnce(rules());
    const { changes, sent } = setup();
    expect(await changes.createTransaction(ASKED)).toMatchObject({
      changed: false,
      schedule: null,
      scheduleNotChecked: null,
      rules: { filled: ["category"] },
    });
    // A payee they made can't be sent: it is only said.
    openRules.mockResolvedValue(rules({ madePayee: () => true }));
    expect(await changes.createTransaction(ASKED)).toMatchObject({
      scheduleNotChecked: "may-make-payee",
      rules: { filled: [], notUsed: "may-make-payee" },
    });
    await expect(
      changes.createTransaction({ ...ASKED, id: ID.replace("7c", "8c") }),
    ).rejects.toMatchObject({ code: "invalid-request" });
    expect(sent).toEqual([]);
  });
});

/** A stored row, and a call that says exactly what it is. */
const THERE = stored({ ...NEW, payeeId: "p1" });
const CURRENT = {
  accountId: NEW.accountId,
  date: NEW.date,
  amount: NEW.amount,
  payeeId: "p1",
  categoryId: NEW.categoryId,
  notes: NEW.notes,
};
const update = (to: TransactionUpdate["to"]): TransactionUpdate => ({
  transactionId: ID,
  current: CURRENT,
  to,
});
const REMOVAL = { transactionId: ID, current: CURRENT };

describe("an update", () => {
  it("writes only what differs, of that row alone", async () => {
    const after = stored({ ...THERE.transaction, notes: null });
    finding(THERE, after);
    const { changes, sent } = setup();
    // The amount is so already: a part of a split must never be sent one.
    expect(
      await changes.updateTransaction(
        update({ amount: NEW.amount, notes: null }),
      ),
    ).toEqual({
      changed: true,
      previous: THERE.transaction,
      transaction: after.transaction,
    });
    expect(sent).toEqual([
      [
        "transactions-batch-update",
        { updated: [{ id: ID, notes: null }], runTransfers: false },
      ],
    ]);
  });

  it("writes every field by Actual's names, a new payee made first", async () => {
    finding(stored({ ...THERE.transaction, categoryId: null }), THERE);
    const { changes, sent } = setup();
    await changes.updateTransaction({
      transactionId: ID,
      current: { ...CURRENT, categoryId: null },
      to: {
        accountId: "card",
        date: "2026-12-02",
        amount: 5,
        payee: { newName: "Book Shop" },
        notes: "milk",
      },
    });
    expect(sent).toEqual([
      ["payee-create", { name: "Book Shop" }],
      [
        "transactions-batch-update",
        {
          updated: [
            {
              id: ID,
              account: "card",
              date: "2026-12-02",
              amount: 5,
              payee: "made-payee",
              notes: "milk",
            },
          ],
          runTransfers: false,
        },
      ],
    ]);
  });

  it("is checked for what differs alone", async () => {
    // Reconciled: its notes can change, and its day, asked as it is, doesn't.
    const locked = stored({ ...THERE.transaction, reconciled: true });
    finding(locked, locked);
    const { changes, sent } = setup();
    await changes.updateTransaction(update({ date: NEW.date, notes: "milk" }));
    expect(sent).toHaveLength(1);
  });

  it("sends nothing when it is so already, whatever `current` says", async () => {
    finding(THERE);
    const { changes, sent } = setup();
    const asked = update({ notes: "bread" });
    expect(
      await changes.updateTransaction({
        ...asked,
        current: { ...CURRENT, notes: "older" },
      }),
    ).toMatchObject({ changed: false, previous: THERE.transaction });
    expect(sent).toEqual([]);
  });

  it("sends nothing when it is refused, or isn't there", async () => {
    const { changes, sent } = setup();
    finding(THERE, null);
    const stale = { ...update({ notes: "x" }) };
    await expect(
      changes.updateTransaction({
        ...stale,
        current: { ...CURRENT, amount: 1 },
      }),
    ).rejects.toMatchObject({ code: "changed-since" });
    await expect(changes.updateTransaction(stale)).rejects.toMatchObject({
      code: "not-found",
    });
    expect(sent).toEqual([]);
  });
});

describe("a delete", () => {
  it("deletes that row alone, and answers what it was", async () => {
    finding(THERE, null);
    const { changes, sent } = setup();
    expect(await changes.deleteTransaction(REMOVAL)).toEqual({
      previous: THERE.transaction,
    });
    expect(sent).toEqual([
      [
        "transactions-batch-update",
        { deleted: [{ id: ID }], runTransfers: false },
      ],
    ]);
  });

  it("sends nothing for one deleted already, and says so", async () => {
    finding(null);
    dead.rows = [{ id: ID, tombstone: true }];
    const { changes, sent } = setup();
    expect(await changes.deleteTransaction(REMOVAL)).toEqual({
      previous: null,
    });
    expect(sent).toEqual([]);
  });

  it("sends nothing when it is refused, or was never there", async () => {
    const { changes, sent } = setup();
    finding(THERE, null);
    await expect(
      changes.deleteTransaction({
        ...REMOVAL,
        current: { ...CURRENT, notes: null },
      }),
    ).rejects.toMatchObject({ code: "changed-since" });
    await expect(changes.deleteTransaction(REMOVAL)).rejects.toMatchObject({
      code: "not-found",
    });
    expect(sent).toEqual([]);
  });

  it.each<[string, StoredRow | Error]>([
    ["is still there", THERE],
    ["can't be read back", new Error("https://secret.example.test")],
  ])("is write-unconfirmed when the row %s", async (_, readBack) => {
    finding(THERE, readBack);
    const { changes } = setup();
    await expect(changes.deleteTransaction(REMOVAL)).rejects.toMatchObject({
      code: "write-unconfirmed",
    });
  });
});

describe("marking several", () => {
  const OTHER = ID.replace("7c", "8c");
  const plain = (id: string, cleared: boolean) => ({
    transaction: row({ id, cleared }),
  });
  const target = (id: string) => ({
    transactionId: id,
    date: "2026-10-10",
    amount: -100,
  });
  const MARK = { transactions: [target(ID), target(OTHER)], cleared: true };

  it("sends one message with the rows that aren't so, a split's parts too", async () => {
    const whole = {
      transaction: row({ id: ID, cleared: false, isSplit: true }),
    };
    const parts = ["p1", "p2"].map((id) =>
      row({ id, parentId: ID, cleared: false }),
    );
    readParts.mockResolvedValue(parts);
    finding(whole, plain(OTHER, false), plain(ID, true), plain(OTHER, true));
    const deliver = vi.fn(async () => undefined);
    const { changes, sent } = setup(deliver);
    expect(await changes.setCleared(MARK)).toMatchObject([
      { transaction: { id: ID, cleared: true }, changed: true },
      { transaction: { id: OTHER, cleared: true }, changed: true },
    ]);
    expect(sent).toEqual([
      [
        "transactions-batch-update",
        {
          updated: [ID, "p1", "p2", OTHER].map((id) => ({ id, cleared: true })),
          runTransfers: false,
        },
      ],
    ]);
    expect(deliver).toHaveBeenCalledTimes(1);
  });

  it("leaves out one that is so, and sends nothing when all are", async () => {
    finding(
      plain(ID, true),
      plain(OTHER, false),
      plain(ID, true),
      plain(OTHER, true),
    );
    const { changes, sent } = setup();
    const some = await changes.setCleared(MARK);
    expect(some.map(({ changed }) => changed)).toEqual([false, true]);
    expect(sent).toMatchObject([
      [expect.any(String), { updated: [{ id: OTHER, cleared: true }] }],
    ]);

    const deliver = vi.fn(async () => undefined);
    const repeat = setup(deliver);
    finding(plain(ID, true), plain(OTHER, true));
    const none = await repeat.changes.setCleared(MARK);
    expect(none.map(({ changed }) => changed)).toEqual([false, false]);
    expect(repeat.sent).toEqual([]);
    expect(deliver).not.toHaveBeenCalled();
  });

  it("sends nothing when one of them is refused", async () => {
    const { changes, sent } = setup();
    finding(plain(ID, false), null);
    await expect(changes.setCleared(MARK)).rejects.toThrow(
      /\[1\]: no transaction has that id/,
    );
    finding(plain(ID, false), null);
    dead.rows = [{ id: OTHER, tombstone: true }];
    dead.id = OTHER;
    await expect(changes.setCleared(MARK)).rejects.toThrow(
      /\[1\]: it was deleted/,
    );
    const twice = { ...MARK, transactions: [target(ID), target(ID)] };
    await expect(changes.setCleared(twice)).rejects.toThrow(/earlier one/);
    expect(sent).toEqual([]);
  });

  it.each<[string, StoredRow | null | Error]>([
    ["is gone", null],
    ["can't be read back", new Error("https://secret.example.test")],
  ])("is write-unconfirmed when one of them %s", async (_, second) => {
    finding(plain(ID, false), plain(OTHER, false), plain(ID, true), second);
    await expect(setup().changes.setCleared(MARK)).rejects.toMatchObject({
      code: "write-unconfirmed",
    });
  });
});

describe("reconciling an account", () => {
  const NOW = Date.UTC(2026, 11, 26, 9);
  const marked = (id: string, change: Partial<MarkedRow> = {}): MarkedRow => ({
    id,
    accountId: "checking",
    date: "2026-10-10",
    amount: -100,
    parentId: null,
    cleared: true,
    reconciled: false,
    ...change,
  });
  const BEFORE: AccountRows = {
    wholes: [marked("w1"), marked("w2"), marked("w3", { cleared: false })],
    lastReconciled: null,
  };
  const AFTER: AccountRows = {
    ...BEFORE,
    wholes: BEFORE.wholes.map((item) => ({
      ...item,
      reconciled: item.cleared,
    })),
    lastReconciled: new Date(NOW).toISOString(),
  };
  const ASKED = { accountId: "checking", bankBalance: -200, toLockCount: 2 };
  const DATE = [
    "account-update",
    { id: "checking", last_reconciled: String(NOW) },
  ];
  /** The changes over a library whose message `failing` fails. */
  const reconciling = (failing?: string) => {
    const sent: unknown[] = [];
    const deliver = vi.fn(async () => undefined);
    const library = {
      on: () => undefined,
      send: async (name: string, args: unknown) => {
        if (name === failing) throw new Error("https://secret.example.test");
        sent.push([name, args]);
      },
    } as unknown as Library;
    return {
      changes: createChanges(library, deliver, () => NOW),
      sent,
      deliver,
    };
  };
  const reads = (...found: (AccountRows | Error)[]) => {
    readAccountRows.mockReset();
    readSplitParts
      .mockReset()
      .mockResolvedValue([marked("p1", { parentId: "w2" })]);
    for (const item of found) {
      if (item instanceof Error) readAccountRows.mockRejectedValueOnce(item);
      else readAccountRows.mockResolvedValueOnce(item);
    }
  };

  it("writes the date and the locks, then sends them once", async () => {
    reads(BEFORE, AFTER);
    const { changes, sent, deliver } = reconciling();
    expect(await changes.reconcileAccount(ASKED)).toEqual({
      changed: true,
      lockedCount: 2,
      previousLastReconciled: null,
      now: {
        clearedBalance: -200,
        unclearedBalance: -100,
        toLockCount: 0,
        lastReconciled: "2026-12-26T09:00:00.000Z",
      },
    });
    expect(sent).toEqual([
      DATE,
      [
        "transactions-batch-update",
        {
          updated: ["w1", "w2", "p1"].map((id) => ({ id, reconciled: true })),
          runTransfers: false,
        },
      ],
    ]);
    expect(deliver).toHaveBeenCalledTimes(1);
    // Every split of the budget: read once, for the locks.
    expect(readSplitParts).toHaveBeenCalledTimes(1);
  });

  it("writes the date alone when there is nothing to lock", async () => {
    reads(AFTER, AFTER);
    const { changes, sent } = reconciling();
    await changes.reconcileAccount({ ...ASKED, toLockCount: 0 });
    expect(sent).toEqual([DATE]);
  });

  it.each(["account-update", "transactions-batch-update"])(
    "sends nothing when %s fails in the copy",
    async (failing) => {
      reads(BEFORE);
      const { changes, deliver } = reconciling(failing);
      await expect(changes.reconcileAccount(ASKED)).rejects.toMatchObject({
        code: "actual-error",
      });
      expect(deliver).not.toHaveBeenCalled();
    },
  );

  it("writes nothing for a repeat, nor when it is refused", async () => {
    const { changes, sent, deliver } = reconciling();
    reads(AFTER);
    expect(await changes.reconcileAccount(ASKED)).toMatchObject({
      changed: false,
      lockedCount: 0,
      now: { lastReconciled: AFTER.lastReconciled },
    });
    reads(BEFORE, BEFORE);
    await expect(
      changes.reconcileAccount({ ...ASKED, bankBalance: 200 }),
    ).rejects.toMatchObject({ code: "balances-differ" });
    await expect(
      changes.reconcileAccount({ ...ASKED, toLockCount: 1 }),
    ).rejects.toMatchObject({ code: "changed-since" });
    expect(sent).toEqual([]);
    expect(deliver).not.toHaveBeenCalled();
  });

  it("is write-unconfirmed when it can't be read back", async () => {
    reads(BEFORE, new Error("https://secret.example.test"));
    await expect(
      reconciling().changes.reconcileAccount(ASKED),
    ).rejects.toMatchObject({ code: "write-unconfirmed" });
  });
});

describe("a request key used before", () => {
  it("answers a repeat with the first one, and refuses anything else", async () => {
    const { changes, sent } = setup();
    const first = stored({
      accountId: NEW.accountId,
      date: NEW.date,
      amount: NEW.amount,
      payeeId: "p1",
      categoryId: NEW.categoryId,
      notes: NEW.notes,
      cleared: NEW.cleared,
    });
    finding(first, first);
    expect(await changes.createTransaction(NEW)).toEqual({
      transaction: first.transaction,
      parts: [],
      changed: false,
      schedule: null,
      scheduleNotChecked: null,
    });
    await expect(
      changes.createTransaction({ ...NEW, notes: "milk" }),
    ).rejects.toThrow(/used for a different transaction/);
    expect(sent).toEqual([]);
  });
});

describe("a failure once the change was sent", () => {
  const ASKED = { transactionId: ID, from: null, to: "food" };

  it.each<[string, StoredRow | null | Error]>([
    ["the read-back fails", new ActualError("actual-error")],
    ["the read-back throws anything", new Error("https://secret.example.test")],
    ["the row is gone", null],
  ])("is write-unconfirmed when %s", async (_, readBack) => {
    const cases = [
      [null, (c: BudgetChanges) => c.createTransaction(NEW)],
      [stored(), (c: BudgetChanges) => c.setCategory(ASKED)],
      [
        THERE,
        (c: BudgetChanges) => c.updateTransaction(update({ notes: "milk" })),
      ],
    ] as const;
    for (const [there, change] of cases) {
      const { changes } = setup();
      finding(there, readBack);
      const thrown = await change(changes).catch((error) => error);
      expect(thrown).toMatchObject({ code: "write-unconfirmed" });
      expect(thrown.message).not.toContain("secret");
    }
  });

  it("is write-unconfirmed when sending fails in any way", async () => {
    finding(stored());
    const { changes } = setup(() => Promise.reject(new Error("no session")));
    await expect(changes.setCategory(ASKED)).rejects.toMatchObject({
      code: "write-unconfirmed",
    });
  });

  it("is what the sending says, when it knows that nothing was sent", async () => {
    finding(stored());
    const { changes } = setup(() =>
      Promise.reject(new ActualError("actual-error")),
    );
    await expect(changes.setCategory(ASKED)).rejects.toMatchObject({
      code: "actual-error",
    });
  });

  it("is a plain failure when it came before: nothing was sent", async () => {
    finding(stored());
    let delivered = false;
    const changes = createChanges(
      {
        on: () => undefined,
        send: () => Promise.reject(new Error("broken")),
      } as unknown as Library,
      async () => {
        delivered = true;
      },
    );
    await expect(changes.setCategory(ASKED)).rejects.toMatchObject({
      code: "actual-error",
    });
    expect(delivered).toBe(false);
  });
});

describe("several transactions added at once", () => {
  const NOW = 1_766_000_000_000;
  const idOf = (place: number) => `7c9e6679-7425-40de-944b-e07fc1f90b0${place}`;
  const item = (place: number, change: Partial<NewTransaction> = {}) => ({
    ...NEW,
    id: idOf(place),
    amount: -100 * (place + 1),
    ...change,
  });
  const THREE = [
    item(0, { payee: { newName: "Corner Bakery" } }),
    item(1, { payee: { newName: "corner bakery" } }),
    item(2),
  ];
  const storedAs = (asked: NewTransaction, payeeId: string | null) =>
    stored({ ...asked, payeeId });
  const adding = (clock: () => number = () => NOW) => {
    const sent: unknown[] = [];
    const library = {
      on: () => undefined,
      send: async (name: string, args: unknown) => {
        sent.push([name, args]);
        return name === "payee-create" ? "made-payee" : undefined;
      },
    } as unknown as Library;
    return {
      changes: createChanges(library, async () => undefined, clock),
      sent,
    };
  };
  const madeAll = (asked: readonly NewTransaction[]) =>
    asked.map((one) =>
      storedAs(
        one,
        one.payee !== null && "newName" in one.payee ? "made-payee" : "p1",
      ),
    );

  it("makes each payee once, then sends them all in one message, in their order", async () => {
    finding(null, null, null, ...madeAll(THREE));
    const { changes, sent } = adding();
    const made = await changes.createTransactions({ transactions: THREE });
    expect(made.changed).toBe(true);
    expect(made.transactions.map(({ transaction }) => transaction.id)).toEqual(
      THREE.map(({ id }) => id),
    );
    expect(sent).toEqual([
      ["payee-create", { name: "Corner Bakery" }],
      [
        "transactions-batch-update",
        {
          added: [
            expect.objectContaining({
              id: idOf(0),
              payee: "made-payee",
              sort_order: NOW,
            }),
            expect.objectContaining({
              id: idOf(1),
              payee: "made-payee",
              sort_order: NOW - 1024,
            }),
            expect.objectContaining({
              id: idOf(2),
              payee: "p1",
              sort_order: NOW - 2048,
            }),
          ],
          runTransfers: false,
        },
      ],
    ]);
    // Each looked for its own schedule.
    expect(findSchedule).toHaveBeenCalledTimes(3);
  });

  it("keeps their order however long each takes, the clock read once", async () => {
    finding(null, null, null, ...madeAll(THREE));
    // The first read is the opening's.
    let ticks = -1;
    // Five seconds between two reads: more than a place's step.
    const { changes, sent } = adding(() => NOW + 5000 * ticks++);
    await changes.createTransactions({ transactions: THREE });
    const [, [, batch]] = sent as [
      unknown,
      [string, { added: { sort_order: number }[] }],
    ];
    expect(batch.added.map(({ sort_order }) => sort_order)).toEqual([
      NOW,
      NOW - 1024,
      NOW - 2048,
    ]);
  });

  it("runs the rules over each in turn, and links each to its own schedule", async () => {
    const asked = THREE.map((one) => ({
      ...one,
      categoryId: null,
      fillFromRules: true as const,
    }));
    finding(null, null, null, ...madeAll(asked));
    const order: string[] = [];
    const run = vi.fn(async (row: { id: string; amount: number }) => {
      order.push(row.id);
      return {
        ruled: {
          ...row,
          category: "food",
          ...(row.amount === -200 ? { schedule: "s-rent" } : {}),
        },
      };
    });
    openRules.mockResolvedValue({
      linkSchedules: true,
      run,
      madePayee: () => false,
      checkMadeNoPayee: () => undefined,
    });
    const { changes, sent } = adding();
    const made = await changes.createTransactions({ transactions: asked });
    expect(order).toEqual(asked.map(({ id }) => id));
    // Read once, however many rows: and after the payee was made.
    expect(openRules).toHaveBeenCalledTimes(1);
    expect(sent[0]).toEqual(["payee-create", { name: "Corner Bakery" }]);
    const [, batch] = sent[1] as [string, { added: Record<string, unknown>[] }];
    expect(batch.added.map(({ schedule }) => schedule)).toEqual([
      undefined,
      "s-rent",
      undefined,
    ]);
    expect(batch.added.every(({ category }) => category === "food")).toBe(true);
    expect(made.transactions.map(({ rules }) => rules?.filled)).toEqual([
      ["category"],
      ["category"],
      ["category"],
    ]);
    expect(findSchedule).not.toHaveBeenCalled();
  });

  it("refuses them all, naming each one at fault, and sends nothing", async () => {
    finding(null, null, null);
    const { changes, sent } = adding();
    const refused = changes.createTransactions({
      transactions: [
        item(0, { amount: 0 }),
        item(1),
        item(2, { categoryId: "nope" }),
      ],
    });
    await expect(refused).rejects.toMatchObject({ code: "invalid-request" });
    await expect(refused).rejects.toThrow(
      /transactions\[0\]: The amount.*transactions\[2\]: No category/,
    );
    expect(sent).toEqual([]);
  });

  it("refuses a hundred at fault in a reason that reaches the client", async () => {
    const hundred = Array.from({ length: 100 }, (_, place) =>
      item(0, {
        id: `7c9e6679-7425-40de-944b-${String(place).padStart(12, "0")}`,
        // Two reasons, so that both are said, each with its places.
        ...(place % 2 === 0 ? { categoryId: "nope" } : { amount: 0 }),
      }),
    );
    finding(...hundred.map(() => null));
    const { changes, sent } = adding();
    const thrown = await changes
      .createTransactions({ transactions: hundred })
      .catch((error: unknown) => error);
    // As the worker sends it, and the server takes it back.
    const taken = fromWire(toWire(thrown), "createTransactions");
    expect(taken.code).toBe("invalid-request");
    expect(taken.reason).toMatch(/^Nothing was added\. /);
    expect(taken.reason).toContain(
      "transactions[0, 2, 4, 6, 8, 10, 12, 14, 16, 18] and 40 more: No category",
    );
    expect(taken.reason).toContain(
      "transactions[1, 3, 5, 7, 9, 11, 13, 15, 17, 19] and 40 more: The amount",
    );
    expect(sent).toEqual([]);
  });

  it("refuses a list that isn't plain, of one account, each once", async () => {
    const { changes } = adding();
    for (const transactions of [
      [],
      [item(0), item(0)],
      [item(0), item(1, { accountId: "card" })],
      [item(0, { categoryId: null, parts: [] })],
    ]) {
      finding(null, null);
      await expect(
        changes.createTransactions({ transactions }),
      ).rejects.toMatchObject({
        code: "invalid-request",
      });
    }
  });

  it("answers a repeat with what the first added, and sends nothing", async () => {
    const asked = THREE.slice(2);
    const there = madeAll(asked);
    finding(...there);
    const { changes, sent } = adding();
    expect(
      await changes.createTransactions({ transactions: asked }),
    ).toMatchObject({
      changed: false,
      transactions: [{ changed: false, transaction: there[0]?.transaction }],
    });
    expect(sent).toEqual([]);
  });

  it("refuses a repeat of which one is another, by its place", async () => {
    const asked = [item(0), item(1)];
    const [first] = madeAll(asked);
    finding(first ?? null, storedAs(item(1, { amount: -5 }), "p1"));
    const { changes, sent } = adding();
    await expect(
      changes.createTransactions({ transactions: asked }),
    ).rejects.toThrow(/transactions\[1\]: This request key was used/);
    expect(sent).toEqual([]);
  });

  it("refuses a list of which only some are there", async () => {
    const asked = [item(0), item(1)];
    finding(madeAll(asked)[0] ?? null, null);
    const { changes, sent } = adding();
    await expect(
      changes.createTransactions({ transactions: asked }),
    ).rejects.toThrow(/added some of these/);
    expect(sent).toEqual([]);
  });

  it("refuses a list one of which was deleted since", async () => {
    finding(null, null);
    dead.rows = [{ id: idOf(1), tombstone: true }];
    dead.id = idOf(1);
    const { changes, sent } = adding();
    await expect(
      changes.createTransactions({ transactions: [item(0), item(1)] }),
    ).rejects.toThrow(
      /transactions\[1\]: the transaction this request key made/,
    );
    expect(sent).toEqual([]);
  });

  it("says it was deleted, not that some are there, when the rest are", async () => {
    finding(madeAll([item(0)])[0] ?? null, null);
    dead.rows = [{ id: idOf(1), tombstone: true }];
    dead.id = idOf(1);
    const { changes } = adding();
    await expect(
      changes.createTransactions({ transactions: [item(0), item(1)] }),
    ).rejects.toThrow(
      /transactions\[1\]: the transaction this request key made/,
    );
  });

  it("is unconfirmed when one can't be read back", async () => {
    finding(null, null, madeAll([item(0)])[0] ?? null, null);
    const { changes } = adding();
    await expect(
      changes.createTransactions({ transactions: [item(0), item(1)] }),
    ).rejects.toMatchObject({ code: "write-unconfirmed" });
  });
});
