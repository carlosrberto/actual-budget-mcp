// list_budget_months: which months the budget has, and each one's totals, as
// get_budget_month gives them for one.

import * as z from "zod";
import type { BudgetFormat, BudgetMonth } from "../actual/index.js";
import { budgetTotals, budgetTotalsSchema } from "./budget-totals.js";
import { defineTool, READS_ONLY } from "./define-tool.js";
import { leftOutOf, leftOutSchema } from "./left-out.js";
import { currencyOf, currencySchema } from "./money.js";
import { MISSING_MONTHS, monthWindow } from "./month-window.js";
import { monthRangeInput } from "./periods.js";

const input = z.strictObject(monthRangeInput);

const output = z.strictObject({
  currency: currencySchema,
  first: z.string().describe("The first month the budget has, YYYY-MM."),
  last: z
    .string()
    .describe("The last one: Actual keeps at least a year ahead."),
  months: z
    .array(z.strictObject({ month: z.string(), totals: budgetTotalsSchema }))
    .describe("The months asked for, oldest first."),
  leftOut: leftOutSchema,
});

export type ListBudgetMonthsOutput = z.infer<typeof output>;

/** The answer, from what the adapter read. */
export function describeBudgetMonths(
  all: readonly string[],
  months: readonly BudgetMonth[],
  format: BudgetFormat,
  missing: number,
): ListBudgetMonthsOutput {
  return {
    currency: currencyOf(format),
    first: all[0] ?? "",
    last: all.at(-1) ?? "",
    months: months.map((month) => ({
      month: month.month,
      totals: budgetTotals(month, format),
    })),
    leftOut: leftOutOf([
      {
        what: "months before the budget starts",
        count: missing,
        why: MISSING_MONTHS,
      },
    ]),
  };
}

export const listBudgetMonths = defineTool({
  name: "list_budget_months",
  title: "List budget months",
  description:
    "Lists the budget's months with each one's totals: income, budgeted, spent, balance, and what was left to budget (or saved, in a tracking budget). The last twelve unless given `start` and `end`; `first` and `last` say which months the budget has. For one month's categories, use get_budget_month; for one category over time, get_category_trend.",
  input,
  output,
  hints: READS_ONLY,
  run: (asked, { budget, today }) =>
    budget.read(async (reader) => {
      const all = await reader.budgetMonths();
      const window = monthWindow(all, asked, today());
      const months: BudgetMonth[] = [];
      for (const month of window.months) {
        months.push(await reader.budgetMonth(month));
      }
      return describeBudgetMonths(
        all,
        months,
        await reader.format(),
        window.missing,
      );
    }),
});
