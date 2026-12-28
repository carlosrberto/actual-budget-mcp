// update_budget_month_amounts and move_budgeted_amount over a fake budget:
// what the arguments become, what the answer says, and the one line in the
// log. What is refused for the amounts there are is
// the adapter's (src/actual/budget-rules.test.ts).

import { describe, expect, it } from "vitest";
import { checkAmounts, MAX_BUDGETED } from "../actual/budget-rules.js";
import type { ChangeCopy, ChangeWriter } from "../actual/change-kinds/kind.js";
import { moveBudgeted } from "../actual/change-kinds/move-budgeted.js";
import { setBudgeted } from "../actual/change-kinds/set-budgeted.js";
import { ActualError } from "../actual/errors.js";
import { budgetFormatFromPrefs } from "../actual/format.js";
import { USD } from "../testing/budget.js";
import { fakeBudgetToChange, setup, TODAY } from "../testing/change-tool.js";
import { type BudgetedById, MONTH, month } from "../testing/months.js";
import { toolsFor } from "./index.js";
import { moveBudgetedAmount } from "./move-budgeted-amount.js";
import { toolsOfSeveral } from "./several-budgets.js";
import { updateBudgetMonthAmounts } from "./update-budget-month-amounts.js";
import { createUsedKeys } from "./used-keys.js";

const JPY = budgetFormatFromPrefs({ defaultCurrencyCode: "JPY" });
const SET = {
  month: MONTH,
  categories: [
    { category: "food", amount: "400", currentAmount: "300.00" },
    { category: "Clubs", amount: "-20.5", currentAmount: "-0" },
  ],
};
const MOVE = {
  month: MONTH,
  from: "Food",
  to: "pets",
  amount: "150",
  fromBudgeted: "100.00",
  toBudgeted: "0",
};
const cents = (before: number, now: number) => ({
  before: { cents: before },
  now: { cents: now },
});

describe("update_budget_month_amounts", () => {
  it("asks for all in one change, and answers each before and after", async () => {
    const { call, budgeted, opened } = setup(updateBudgetMonthAmounts);
    const answer = await call(SET);
    expect(budgeted).toEqual([
      {
        month: MONTH,
        categories: [
          { categoryId: "food", current: 30000, amount: 40000 },
          { categoryId: "clubs", current: 0, amount: -2050 },
        ],
      },
    ]);
    expect(opened()).toBe(1);
    expect(answer).toMatchObject({
      currency: { code: "USD" },
      changed: true,
      month: MONTH,
      categories: [
        {
          category: { id: "food", name: "Food" },
          hidden: false,
          changed: true,
          budgeted: cents(30000, 40000),
          balance: cents(30000, 40000),
          negative: false,
        },
        {
          category: { id: "clubs", name: "Clubs" },
          hidden: true,
          changed: true,
          budgeted: cents(0, -2050),
          negative: true,
        },
      ],
      toBudget: cents(70000, 62050),
      totals: { budgetType: "envelope", toBudget: { cents: 62050 } },
    });
  });

  it("says which it changed, and logs the ids of those alone, and no amount", async () => {
    const { call, logged } = setup(updateBudgetMonthAmounts, {
      setBudgeted: async () => ({
        changed: true,
        before: month({ food: 40000 }),
        now: month({ food: 40000, clubs: -2050 }),
      }),
    });
    expect(await call(SET)).toMatchObject({
      categories: [{ changed: false }, { changed: true }],
    });
    // An id that is no UUID is logged as its hash.
    expect(logged).toEqual([
      {
        level: "info",
        event: "write",
        tool: "update_budget_month_amounts",
        outcome: "ok",
        ids: [expect.stringMatching(/^sha256:/)],
      },
    ]);
  });

  it("has no To Budget in a tracking budget", async () => {
    const now = month({ salary: 5 }, { type: "tracking" });
    const { call, logged } = setup(updateBudgetMonthAmounts, {
      setBudgeted: async () => ({ changed: false, before: now, now }),
    });
    const answer = await call({
      month: MONTH,
      categories: [
        { category: "Salary", amount: "0.05", currentAmount: "0.05" },
      ],
    });
    expect(answer).not.toHaveProperty("toBudget");
    expect(answer).toMatchObject({
      changed: false,
      totals: { budgetType: "tracking" },
    });
    expect(logged).toEqual([]);
  });

  it("doesn't call income negative when more came in than planned", async () => {
    // 0 budgeted and 3000.00 received: Actual's balance is the difference.
    const now = month(
      { salary: 100000 },
      { type: "tracking", carried: { salary: -300000 } },
    );
    const { call } = setup(updateBudgetMonthAmounts, {
      setBudgeted: async () => ({
        changed: true,
        before: month({}, { type: "tracking", carried: { salary: -300000 } }),
        now,
      }),
    });
    const { categories } = (await call({
      month: MONTH,
      categories: [{ category: "Salary", amount: "1000", currentAmount: "0" }],
    })) as { categories: object[] };
    expect(categories).toMatchObject([{ balance: cents(-300000, -200000) }]);
    expect(categories[0]).not.toHaveProperty("negative");
  });

  it("says a refusal by the place in the call, with nothing of the budget's text", async () => {
    const { refused, logged } = setup(updateBudgetMonthAmounts, {
      setBudgeted: async (asked) => {
        checkAmounts(asked, month({ food: 30000, clubs: 700 }), USD);
        throw new Error("not refused");
      },
    });
    const { code, message } = await refused(SET);
    expect(code).toBe("changed-since");
    expect(message).toContain("categories[1] has $7.00 (700 cents) budgeted");
    expect(message).not.toMatch(/clubs|food/i);
    expect(logged).toEqual([]);
  });

  it("logs every id asked for when nobody knows whether it was saved", async () => {
    const { refused, logged } = setup(updateBudgetMonthAmounts, {
      setBudgeted: () => Promise.reject(new ActualError("write-unconfirmed")),
    });
    expect((await refused(SET)).code).toBe("write-unconfirmed");
    expect(logged).toMatchObject([
      { code: "write-unconfirmed", ids: ["not-a-uuid", "not-a-uuid"] },
    ]);
  });

  it("takes a month, and one to a hundred categories, each with both amounts", () => {
    const { accepts } = setup(updateBudgetMonthAmounts);
    const [one] = SET.categories;
    const many = (count: number) => ({
      ...SET,
      categories: Array.from({ length: count }, () => one),
    });
    expect(accepts(many(1))).toBe(true);
    expect(accepts(many(MAX_BUDGETED))).toBe(true);
    expect(accepts(many(0))).toBe(false);
    expect(accepts(many(MAX_BUDGETED + 1))).toBe(false);
    expect(accepts({ ...SET, month: undefined })).toBe(false);
    expect(accepts({ ...SET, month: "2026-13" })).toBe(false);
    for (const field of Object.keys(one ?? {})) {
      const categories = [{ ...one, [field]: undefined }];
      expect(accepts({ ...SET, categories })).toBe(false);
    }
    for (const amount of ["$5", "1,000", "+5", "", 5]) {
      const categories = [{ ...one, amount }];
      expect(accepts({ ...SET, categories })).toBe(false);
    }
  });
});

describe("move_budgeted_amount", () => {
  it("finds what the names mean, and says what is negative now", async () => {
    const { call, moved, logged } = setup(moveBudgetedAmount);
    const answer = await call(MOVE);
    expect(moved).toEqual([
      {
        month: MONTH,
        fromId: "food",
        toId: "pets",
        amount: 15000,
        fromBudgeted: 10000,
        toBudgeted: 0,
      },
    ]);
    expect(answer).toMatchObject({
      changed: true,
      categories: [
        {
          category: { name: "Food" },
          budgeted: cents(10000, -5000),
          negative: true,
        },
        {
          category: { name: "Pets" },
          hidden: true,
          budgeted: cents(0, 15000),
          negative: false,
        },
      ],
      toBudget: cents(90000, 90000),
    });
    expect(logged).toMatchObject([
      { tool: "move_budgeted_amount", outcome: "ok" },
    ]);
    expect(logged[0]?.ids).toHaveLength(2);
  });

  it("isn't negative when money from earlier months covers it", async () => {
    const carried = { food: 9000 };
    const { call } = setup(moveBudgetedAmount, {
      moveBudgeted: async () => ({
        changed: true,
        before: month({}, { carried }),
        now: month({ food: -5000, pets: 5000 }, { carried }),
      }),
    });
    expect(await call(MOVE)).toMatchObject({
      categories: [
        {
          budgeted: cents(0, -5000),
          balance: cents(9000, 4000),
          negative: false,
        },
        {},
      ],
    });
  });

  it("refuses 0, a sign, and a name that is no category's", async () => {
    const { accepts, refused, moved } = setup(moveBudgetedAmount);
    expect((await refused({ ...MOVE, amount: "0.00" })).message).toContain(
      "can't be 0",
    );
    expect(accepts({ ...MOVE, amount: "-5" })).toBe(false);
    expect((await refused({ ...MOVE, to: "nobody" })).code).toBe("not-found");
    for (const field of Object.keys(MOVE)) {
      expect(accepts({ ...MOVE, [field]: undefined })).toBe(false);
    }
    expect(moved).toEqual([]);
  });
});

it("refuses decimals of a currency that has none, in every amount", async () => {
  const format = async () => JPY;
  const set = setup(updateBudgetMonthAmounts, { format });
  const [one] = SET.categories;
  for (const field of ["amount", "currentAmount"]) {
    const categories = [{ ...one, [field]: "5.50" }];
    expect((await set.refused({ ...SET, categories })).message).toContain(
      "no decimals",
    );
  }
  const move = setup(moveBudgetedAmount, { format });
  for (const field of ["amount", "fromBudgeted", "toBudgeted"]) {
    expect(
      (await move.refused({ ...MOVE, [field]: "5.50" })).message,
    ).toContain("no decimals");
  }
  expect([...set.budgeted, ...move.moved]).toEqual([]);
});

/**
 * A budget with these amounts, changed by the adapter's own checks: only
 * what calls Actual's library is played.
 */
function budgetWith(name: string, start: BudgetedById) {
  let there: BudgetedById = start;
  const write = {
    setBudgeted: async (_, amounts) => {
      for (const { categoryId, amount } of amounts) {
        there = { ...there, [categoryId]: amount };
      }
    },
    moveBudgeted: async ({ fromId, toId, amount }) => {
      there = {
        ...there,
        [fromId]: (there[fromId] ?? 0) - amount,
        [toId]: (there[toId] ?? 0) + amount,
      };
    },
  } as Partial<ChangeWriter> as ChangeWriter;
  const copy = {
    budgetMonth: async () => month(there),
    format: async () => USD,
    commit: async (make) => {
      await make(write);
    },
    readBack: (use) => use(),
  } as Partial<ChangeCopy> as ChangeCopy;
  const { deps } = fakeBudgetToChange({
    setBudgeted: (asked) => setBudgeted.make(asked, copy),
    moveBudgeted: (asked) => moveBudgeted.make(asked, copy),
  });
  return {
    amounts: () => there,
    tools: {
      id: name,
      name,
      writes: true,
      tools: toolsFor(deps),
      context: {
        budget: { read: () => Promise.reject(new Error("not read")) },
        today: () => TODAY,
      },
    },
  };
}

describe.each([
  ["update_budget_month_amounts", SET, { food: 40000, clubs: -2050 }],
  [
    "move_budgeted_amount",
    { ...MOVE, to: "clubs", amount: "50", fromBudgeted: "300" },
    { food: 25000, clubs: 5000 },
  ],
])("%s, repeated by mistake in another budget", (name, args, after) => {
  const START = { food: 30000, clubs: 0 };

  async function inBoth(inShop: BudgetedById) {
    const home = budgetWith("Home", START);
    const shop = budgetWith("Shop", inShop);
    const tool = toolsOfSeveral(
      [home.tools, shop.tools],
      createUsedKeys(),
    ).find((one) => one.name === name);
    if (tool === undefined) throw new Error(`no ${name}`);
    const ask = (budget: string) =>
      tool.run(tool.input.parse({ ...args, budget }), home.tools.context);
    await ask("Home");
    expect(home.amounts()).toEqual(after);
    const second = await ask("Shop").catch((thrown: unknown) => thrown);
    return { second, shop: shop.amounts() };
  }

  it.each<[string, BudgetedById]>([
    ["other amounts", { food: 12300, clubs: 700 }],
    ["one amount the same", { food: 30000, clubs: 700 }],
    ["the other the same", { food: 12300, clubs: 0 }],
  ])("is refused there with %s, and changes nothing", async (_, inShop) => {
    const { second, shop } = await inBoth(inShop);
    expect(second).toMatchObject({ code: "changed-since" });
    expect(shop).toEqual(inShop);
  });

  // What is left of the risk (decision 0038): the same names, and the very
  // same amounts, as two months that nobody planned yet have.
  it("is made there only with the very amounts it says", async () => {
    const { second, shop } = await inBoth(START);
    expect(second).toMatchObject({ changed: true });
    expect(shop).toEqual(after);
  });
});
