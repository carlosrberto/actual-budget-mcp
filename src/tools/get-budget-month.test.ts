import { expect, it } from "vitest";
import type { BudgetMonth, BudgetMonthGroup } from "../actual/index.js";
import { GROUPS, USD } from "../testing/budget.js";
import { describeBudgetMonth } from "./get-budget-month.js";
import { describeBudgetMonths } from "./list-budget-months.js";

/** Income has no budget or balance, as in an envelope budget. */
const amounts = (income: boolean) => ({
  budgeted: income ? null : 100,
  activity: income ? 900 : -30,
  balance: income ? null : 70,
});
const groups: BudgetMonthGroup[] = GROUPS.map((group) => ({
  ...group,
  ...amounts(group.income),
  categories: group.categories.map((category) => ({
    ...category,
    ...amounts(category.income),
    rollsOverOverspending: false,
  })),
}));
const totals = {
  month: "2026-10",
  income: 900,
  budgeted: 300,
  spent: -90,
  balance: 210,
  groups,
};
const ENVELOPE: BudgetMonth = {
  ...totals,
  type: "envelope",
  toBudget: 550,
  fromLastMonth: 0,
  lastMonthOverspent: 0,
  heldForNextMonth: 50,
};
const TRACKING: BudgetMonth = {
  ...totals,
  type: "tracking",
  budgetedIncome: 1_000,
};

it("leaves hidden ones out with what happened in them, and has no budget for income", () => {
  const answer = describeBudgetMonth(ENVELOPE, USD, false);
  expect(answer.groups.map((group) => group.name)).toEqual(["Daily", "Income"]);
  expect(answer.groups[0]?.categories.map((c) => c.name)).toEqual(["Food"]);
  expect(answer.groups[1]).not.toHaveProperty("budgeted");
  expect(answer.leftOut).toMatchObject([
    { count: 2, amount: { cents: -60 }, why: expect.stringContaining("count") },
  ]);
  expect(describeBudgetMonth(ENVELOPE, USD, true).leftOut).toEqual([]);
});

it("says that a tracking budget's totals don't count hidden ones, and what was saved", () => {
  const answer = describeBudgetMonth(TRACKING, USD, false);
  expect(answer.totals).toMatchObject({
    budgetType: "tracking",
    // 900 - 90, and 1000 - 300
    saved: { cents: 810 },
    budgetedSavings: { cents: 700 },
  });
  expect(answer.leftOut[0]?.why).toContain("in no total");
});

it("list_budget_months says its ends, and the months it could not list", () => {
  expect(
    describeBudgetMonths(["2026-10", "2026-11"], [ENVELOPE], USD, 11),
  ).toMatchObject({
    first: "2026-10",
    last: "2026-11",
    months: [{ month: "2026-10", totals: { toBudget: { cents: 550 } } }],
    leftOut: [{ count: 11 }],
  });
});
