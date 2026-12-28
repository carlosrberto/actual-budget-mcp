// A budget month over the invented categories of budget.ts, for unit tests
// of what is budgeted. Only tests import it.

import type { BudgetMonth } from "../actual/types.js";
import { GROUPS } from "./budget.js";

export const MONTH = "2026-12";

/** What there is to budget before any category has an amount. */
const TO_BUDGET = 100_000;

/** What each category has budgeted, 0 unless said, by its id. */
export type BudgetedById = Readonly<Record<string, number>>;

/**
 * A month where every balance is what is budgeted and what `carried` brought
 * from earlier months. Income has a budgeted amount in a tracking one alone.
 */
export function month(
  budgeted: BudgetedById = {},
  {
    type = "envelope",
    carried = {},
  }: { type?: BudgetMonth["type"]; carried?: BudgetedById } = {},
): BudgetMonth {
  const amounts = (id: string, income: boolean) => {
    if (income && type === "envelope") {
      return { budgeted: null, activity: 0, balance: null };
    }
    const amount = budgeted[id] ?? 0;
    return {
      budgeted: amount,
      activity: 0,
      balance: amount + (carried[id] ?? 0),
    };
  };
  const total = Object.values(budgeted).reduce((sum, item) => sum + item, 0);
  const common = {
    month: MONTH,
    income: 0,
    budgeted: total,
    spent: 0,
    balance: total,
    groups: GROUPS.map((group) => ({
      ...group,
      ...amounts(group.id, group.income),
      categories: group.categories.map((category) => ({
        ...category,
        ...amounts(category.id, category.income),
        rollsOverOverspending: false,
      })),
    })),
  };
  return type === "tracking"
    ? { ...common, type, budgetedIncome: 0 }
    : {
        ...common,
        type,
        toBudget: TO_BUDGET - total,
        fromLastMonth: TO_BUDGET,
        lastMonthOverspent: 0,
        heldForNextMonth: 0,
      };
}
