// get_budget_month: one month of the budget, as Actual's budget page
// shows it: the month's totals, then each group and category with what
// was budgeted, what happened and what is left. The numbers are the
// page's own cells (src/actual/budget-months.ts), not sums made here.

import * as z from "zod";
import { monthOf } from "../actual/days.js";
import type {
  BudgetFormat,
  BudgetMonth,
  BudgetMonthAmounts,
} from "../actual/index.js";
import { budgetTotals, budgetTotalsSchema } from "./budget-totals.js";
import { defineTool, READS_ONLY } from "./define-tool.js";
import { leftOutOf, leftOutSchema } from "./left-out.js";
import { currencyOf, currencySchema, money, moneySchema } from "./money.js";
import { monthSchema } from "./periods.js";

const input = z.strictObject({
  month: monthSchema
    .optional()
    .describe("The month, YYYY-MM. Default: the current one."),
  includeHidden: z
    .boolean()
    .default(false)
    .describe(
      "Also list hidden categories and groups. Off by default, as Actual's budget page hides them.",
    ),
});

const line = {
  id: z.string(),
  name: z.string(),
  income: z.boolean(),
  hidden: z.boolean(),
  budgeted: moneySchema
    .optional()
    .describe("Absent where Actual has none: income in an envelope budget."),
  activity: moneySchema.describe(
    "What happened in the month: negative is money spent, positive money received or refunded.",
  ),
  balance: moneySchema
    .optional()
    .describe(
      "What is left, carried-over money included: negative is overspent. Absent where Actual has none.",
    ),
};

const output = z.strictObject({
  month: z.string(),
  currency: currencySchema,
  totals: budgetTotalsSchema,
  groups: z.array(
    z.strictObject({
      ...line,
      categories: z.array(
        z.strictObject({
          ...line,
          rollsOverOverspending: z
            .boolean()
            .describe(
              "Whether a negative balance stays in the category next month, instead of being taken from To Budget.",
            ),
        }),
      ),
    }),
  ),
  leftOut: leftOutSchema,
});

export type GetBudgetMonthOutput = z.infer<typeof output>;

/** The answer, from what the adapter read. */
export function describeBudgetMonth(
  month: BudgetMonth,
  format: BudgetFormat,
  includeHidden: boolean,
): GetBudgetMonthOutput {
  const amounts = ({ budgeted, activity, balance }: BudgetMonthAmounts) => ({
    ...(budgeted === null ? {} : { budgeted: money(budgeted, format) }),
    activity: money(activity, format),
    ...(balance === null ? {} : { balance: money(balance, format) }),
  });
  const label = (item: {
    readonly id: string;
    readonly name: string;
    readonly income: boolean;
  }) => ({ id: item.id, name: item.name, income: item.income });
  const hidden = month.groups.flatMap((group) =>
    group.categories.filter((category) => group.hidden || category.hidden),
  );
  return {
    month: month.month,
    currency: currencyOf(format),
    totals: budgetTotals(month, format),
    groups: month.groups
      .filter((group) => includeHidden || !group.hidden)
      .map((group) => ({
        ...label(group),
        hidden: group.hidden,
        ...amounts(group),
        categories: group.categories
          .filter((category) => includeHidden || !category.hidden)
          .map((category) => ({
            ...label(category),
            hidden: group.hidden || category.hidden,
            ...amounts(category),
            rollsOverOverspending: category.rollsOverOverspending,
          })),
      })),
    leftOut: leftOutOf([
      {
        what: "hidden categories",
        count: includeHidden ? 0 : hidden.length,
        amount: money(
          hidden.reduce((sum, category) => sum + category.activity, 0),
          format,
        ),
        why:
          month.type === "tracking"
            ? "Hidden in Actual, and in no total: a tracking budget's totals don't count them. `amount` is what happened in them. Call again with includeHidden: true to list them."
            : "Hidden in Actual, but the groups' and the month's totals count them, as Actual's do. `amount` is what happened in them. Call again with includeHidden: true to list them.",
      },
    ]),
  };
}

export const getBudgetMonth = defineTool({
  name: "get_budget_month",
  title: "Get a budget month",
  description:
    "Gives one month as Actual's budget page shows it: the money left to budget (in a tracking budget, what was saved), income, and each category's budgeted amount, activity and balance. The current month unless given one. Use it for what is left to spend in a category, or what is overspent. For a category over several months, use get_category_trend; for each month's totals, list_budget_months.",
  input,
  output,
  hints: READS_ONLY,
  run: ({ month, includeHidden }, { budget, today }) =>
    budget.read(async (reader) =>
      describeBudgetMonth(
        await reader.budgetMonth(month ?? monthOf(today())),
        await reader.format(),
        includeHidden,
      ),
    ),
});
