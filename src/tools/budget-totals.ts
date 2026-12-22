// A budget month's totals, as get_budget_month and list_budget_months both
// give them, for the two kinds of budget Actual has.

import * as z from "zod";
import type { BudgetFormat, BudgetMonth } from "../actual/index.js";
import { money, moneySchema } from "./money.js";

const common = {
  income: moneySchema.describe(
    "Received in the month, as the budget page counts it: starting balances of on-budget accounts are in it.",
  ),
  budgeted: moneySchema.describe("Budgeted for spending categories."),
  spent: moneySchema.describe(
    "What the spending categories did: negative is money spent, refunds taken off.",
  ),
  balance: moneySchema.describe(
    "What the spending categories have left, all together.",
  ),
};

export const budgetTotalsSchema = z.discriminatedUnion("budgetType", [
  z.strictObject({
    budgetType: z.literal("envelope"),
    toBudget: moneySchema.describe(
      "To Budget: money not yet given to a category; negative when overbudgeted. fromLastMonth + income + lastMonthOverspent - budgeted - heldForNextMonth.",
    ),
    fromLastMonth: moneySchema,
    lastMonthOverspent: moneySchema.describe(
      "Last month's overspending, taken from this month: zero or negative.",
    ),
    heldForNextMonth: moneySchema,
    ...common,
  }),
  z.strictObject({
    budgetType: z.literal("tracking"),
    budgetedIncome: moneySchema,
    saved: moneySchema.describe("Income less what was spent."),
    budgetedSavings: moneySchema.describe(
      "Budgeted income less what was budgeted.",
    ),
    ...common,
  }),
]);

export type BudgetTotals = z.infer<typeof budgetTotalsSchema>;

export function budgetTotals(
  month: BudgetMonth,
  format: BudgetFormat,
): BudgetTotals {
  const inCurrency = (cents: number) => money(cents, format);
  const totals = {
    income: inCurrency(month.income),
    budgeted: inCurrency(month.budgeted),
    spent: inCurrency(month.spent),
    balance: inCurrency(month.balance),
  };
  if (month.type === "tracking") {
    return {
      budgetType: "tracking",
      budgetedIncome: inCurrency(month.budgetedIncome),
      saved: inCurrency(month.income + month.spent),
      budgetedSavings: inCurrency(month.budgetedIncome - month.budgeted),
      ...totals,
    };
  }
  return {
    budgetType: "envelope",
    toBudget: inCurrency(month.toBudget),
    fromLastMonth: inCurrency(month.fromLastMonth),
    lastMonthOverspent: inCurrency(month.lastMonthOverspent),
    heldForNextMonth: inCurrency(month.heldForNextMonth),
    ...totals,
  };
}
