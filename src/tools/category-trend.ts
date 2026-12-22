// category_trend: one category month by month, from the budget page's
// own cells, so each month says what get_budget_month says of it.

import * as z from "zod";
import { monthOf } from "../actual/days.js";
import type {
  BudgetFormat,
  BudgetMonth,
  BudgetMonthCategory,
} from "../actual/index.js";
import { defineTool, READS_ONLY } from "./define-tool.js";
import { leftOutOf, leftOutSchema } from "./left-out.js";
import { currencyOf, currencySchema, money, moneySchema } from "./money.js";
import { monthWindow } from "./month-window.js";
import { namedInput, pick } from "./named.js";
import { monthRangeInput } from "./periods.js";

const input = z.strictObject({
  category: namedInput("category"),
  ...monthRangeInput,
});

const output = z.strictObject({
  currency: currencySchema,
  category: z.strictObject({
    id: z.string(),
    name: z.string(),
    group: z.string(),
    income: z.boolean(),
    hidden: z.boolean(),
  }),
  months: z
    .array(
      z.strictObject({
        month: z.string(),
        activity: moneySchema.describe(
          "Negative is money spent, positive money received or refunded.",
        ),
        budgeted: moneySchema.optional(),
        balance: moneySchema
          .optional()
          .describe("Left at the end of the month: negative is overspent."),
      }),
    )
    .describe("Oldest first, months with nothing in them too."),
  total: moneySchema.describe("The activity of every month listed."),
  monthlyAverage: moneySchema
    .nullable()
    .describe(
      "The average activity of the listed months before the current one, which isn't over; null when there is none.",
    ),
  leftOut: leftOutSchema,
});

export type CategoryTrendOutput = z.infer<typeof output>;

interface CategoryMonth {
  readonly month: string;
  readonly category: BudgetMonthCategory;
}

/** The category's line in each month; every month lists every category. */
export function linesOf(
  months: readonly BudgetMonth[],
  categoryId: string,
): readonly CategoryMonth[] {
  return months.flatMap(({ month, groups }) =>
    groups
      .flatMap((group) => group.categories)
      .filter((category) => category.id === categoryId)
      .map((category) => ({ month, category })),
  );
}

/** The answer, from what the adapter read. */
export function describeTrend(
  category: CategoryTrendOutput["category"],
  lines: readonly CategoryMonth[],
  format: BudgetFormat,
  { today, missing }: { readonly today: string; readonly missing: number },
): CategoryTrendOutput {
  const sum = (of: readonly CategoryMonth[]) =>
    of.reduce((total, line) => total + line.category.activity, 0);
  const over = lines.filter((line) => line.month < monthOf(today));
  return {
    currency: currencyOf(format),
    category,
    months: lines.map(({ month, category: line }) => ({
      month,
      activity: money(line.activity, format),
      ...(line.budgeted === null
        ? {}
        : { budgeted: money(line.budgeted, format) }),
      ...(line.balance === null
        ? {}
        : { balance: money(line.balance, format) }),
    })),
    total: money(sum(lines), format),
    monthlyAverage:
      over.length === 0
        ? null
        : money(Math.round(sum(over) / over.length), format),
    leftOut: leftOutOf([
      {
        what: "months before the budget starts",
        count: missing,
        why: "The budget has nothing that early, so they are not in the average either.",
      },
    ]),
  };
}

export const categoryTrend = defineTool({
  name: "category_trend",
  title: "Show a category over time",
  description:
    "Shows one category month by month: what was spent (or received), what was budgeted, and the balance, with the total and the monthly average. The last twelve months unless given `start` and `end`. Every number is the one Actual's budget page shows for that month.",
  input,
  output,
  hints: READS_ONLY,
  run: ({ category: wanted, ...asked }, { budget, today }) =>
    budget.read(async (reader) => {
      const categories = (await reader.categoryGroups()).flatMap((group) =>
        group.categories.map((category) => ({
          ...category,
          hidden: category.hidden || group.hidden,
          group: group.name,
        })),
      );
      const category = pick(categories, wanted, "category");
      const now = today();
      const all = await reader.budgetMonths();
      const { months, missing } = monthWindow(all, asked, now);
      const read: BudgetMonth[] = [];
      for (const month of months) read.push(await reader.budgetMonth(month));
      return describeTrend(
        category,
        linesOf(read, category.id),
        await reader.format(),
        { today: now, missing },
      );
    }),
});
