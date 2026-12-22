// get_category_trend: one category month by month, from the budget page's
// own cells, so each month says what get_budget_month says of it.

import * as z from "zod";
import { monthOf } from "../actual/days.js";
import type {
  Account,
  BudgetFormat,
  BudgetMonth,
  BudgetMonthCategory,
  Transaction,
} from "../actual/index.js";
import { defineTool, READS_ONLY } from "./define-tool.js";
import { leftOutOf, leftOutSchema } from "./left-out.js";
import { currencyOf, currencySchema, money, moneySchema } from "./money.js";
import { MISSING_MONTHS, monthWindow } from "./month-window.js";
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
  monthlyAverage: z
    .strictObject({
      amount: moneySchema,
      months: z.int().describe("How many months it is the average of."),
      from: z.string(),
      to: z.string(),
    })
    .nullable()
    .describe(
      "The average activity of the listed months that count: from the category's first transaction ever, to the month before the current one, which isn't over. Months in between with nothing in them count as zero. Null when no month counts.",
    ),
  leftOut: leftOutSchema,
});

export type GetCategoryTrendOutput = z.infer<typeof output>;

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

/**
 * The month of the category's first transaction, or null without one.
 * The budget's own first month won't do: Actual starts it three months
 * before the first transaction (`getBudgetRange`), and a category can be
 * much younger than its budget.
 */
export function firstMonthOf(
  categoryId: string,
  accounts: readonly Account[],
  rows: readonly Transaction[],
): string | null {
  const onBudget = new Set(
    accounts.filter((account) => !account.offBudget).map(({ id }) => id),
  );
  return rows
    .filter(
      (row) => row.categoryId === categoryId && onBudget.has(row.accountId),
    )
    .map((row) => monthOf(row.date))
    .reduce<string | null>(
      (first, month) => (first === null || month < first ? month : first),
      null,
    );
}

/** The answer, from what the adapter read. */
export function describeTrend(
  category: GetCategoryTrendOutput["category"],
  lines: readonly CategoryMonth[],
  format: BudgetFormat,
  {
    today,
    firstMonth,
    missing,
  }: {
    readonly today: string;
    readonly firstMonth: string | null;
    readonly missing: number;
  },
): GetCategoryTrendOutput {
  const sum = (of: readonly CategoryMonth[]) =>
    of.reduce((total, line) => total + line.category.activity, 0);
  const over = lines.filter((line) => line.month < monthOf(today));
  const counted = over.filter(
    (line) => firstMonth !== null && line.month >= firstMonth,
  );
  const [from] = counted;
  const to = counted.at(-1);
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
      from === undefined || to === undefined
        ? null
        : {
            amount: money(Math.round(sum(counted) / counted.length), format),
            months: counted.length,
            from: from.month,
            to: to.month,
          },
    leftOut: leftOutOf([
      {
        what: "months before the budget starts",
        count: missing,
        why: MISSING_MONTHS,
      },
      {
        what: "listed months not in the average",
        count: over.length - counted.length,
        why:
          firstMonth === null
            ? "The category has no transaction in an on-budget account."
            : "They are before the category's first transaction.",
      },
    ]),
  };
}

export const getCategoryTrend = defineTool({
  name: "get_category_trend",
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
        {
          today: now,
          firstMonth: firstMonthOf(
            category.id,
            await reader.accounts(),
            await reader.transactions({ categoryId: category.id }),
          ),
          missing,
        },
      );
    }),
});
