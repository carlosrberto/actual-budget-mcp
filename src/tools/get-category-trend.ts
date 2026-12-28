// get_category_trend: categories month by month, from the budget page's
// own cells, so each month says what get_budget_month says of it.

import * as z from "zod";
import { monthOf } from "../actual/days.js";
import type {
  Account,
  BudgetFormat,
  BudgetMonth,
  BudgetMonthAmounts,
  Transaction,
} from "../actual/index.js";
import { checkFits } from "./answer-size.js";
import { defineTool, READS_ONLY } from "./define-tool.js";
import { leftOutOf, leftOutSchema } from "./left-out.js";
import { currencyOf, currencySchema, money, moneySchema } from "./money.js";
import { MISSING_MONTHS, monthWindow } from "./month-window.js";
import { pickAll, severalInput } from "./named.js";
import { monthRangeInput } from "./periods.js";

/** As many as fit in one answer over the default year (answer-size.ts). */
const MAX_CATEGORIES = 15;

const input = z.strictObject({
  category: severalInput().describe(
    `The category, or up to ${MAX_CATEGORIES} to compare: id or exact name, or a list.`,
  ),
  ...monthRangeInput,
});

const categorySchema = z.strictObject({
  id: z.string(),
  name: z.string(),
  group: z.string(),
  income: z.boolean(),
  hidden: z.boolean(),
});

/** Described where the answer has it first, and not again per category. */
const bareTrend = {
  months: z.array(
    z.strictObject({
      month: z.string(),
      activity: moneySchema,
      budgeted: moneySchema.optional(),
      balance: moneySchema.optional(),
    }),
  ),
  total: moneySchema,
  monthlyAverage: z
    .strictObject({
      amount: moneySchema,
      months: z.int(),
      from: z.string(),
      to: z.string(),
    })
    .nullable(),
};

const output = z.strictObject({
  currency: currencySchema,
  category: categorySchema
    .optional()
    .describe("Only when one category was asked for."),
  ...bareTrend,
  months: bareTrend.months.describe(
    "Oldest first, months with nothing in them too. `activity`: negative is money spent, positive money received or refunded. `balance`: left at the end of the month, negative is overspent.",
  ),
  total: bareTrend.total.describe("The activity of every month listed."),
  monthlyAverage: bareTrend.monthlyAverage.describe(
    "The average activity of the listed months that count, `months` of them: from the category's first transaction ever, to the month before the current one, which isn't over. Months in between with nothing in them count as zero. Null when no month counts.",
  ),
  categories: z
    .array(z.strictObject({ ...categorySchema.shape, ...bareTrend }))
    .optional()
    .describe(
      "Only when several categories were asked for: each one's. `months`, `total` and `monthlyAverage` outside are then all of them together, averaged from the first transaction of any, without `budgeted` or `balance` if one has none.",
    ),
  leftOut: leftOutSchema,
});

export type GetCategoryTrendOutput = z.infer<typeof output>;
type Category = z.infer<typeof categorySchema>;
type Trend = Pick<GetCategoryTrendOutput, keyof typeof bareTrend>;

interface CategoryMonth {
  readonly month: string;
  readonly category: BudgetMonthAmounts;
}

/** One category's months, and the month its average starts from. */
export interface CategorySeries {
  readonly category: Category;
  readonly lines: readonly CategoryMonth[];
  readonly firstMonth: string | null;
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

const earliest = (months: readonly (string | null)[]): string | null =>
  months.reduce(
    (first, month) =>
      first === null || (month !== null && month < first) ? month : first,
    null,
  );

/** The sum, or null if one has none: a sum of the others would look whole. */
const addUp = (amounts: readonly (number | null)[]): number | null =>
  amounts.reduce(
    (sum, amount) => (sum === null || amount === null ? null : sum + amount),
    0,
  );

/** Several categories as if they were one. */
function together(
  series: readonly CategorySeries[],
): Omit<CategorySeries, "category"> {
  const byMonth = Map.groupBy(
    series.flatMap(({ lines }) => lines),
    ({ month }) => month,
  );
  return {
    lines: [...byMonth].map(([month, lines]) => ({
      month,
      category: {
        activity: lines.reduce((sum, line) => sum + line.category.activity, 0),
        budgeted: addUp(lines.map((line) => line.category.budgeted)),
        balance: addUp(lines.map((line) => line.category.balance)),
      },
    })),
    firstMonth: earliest(series.map(({ firstMonth }) => firstMonth)),
  };
}

function trendOf(
  { lines, firstMonth }: Omit<CategorySeries, "category">,
  format: BudgetFormat,
  today: string,
): { readonly trend: Trend; readonly notAveraged: number } {
  const sum = (of: readonly CategoryMonth[]) =>
    of.reduce((total, line) => total + line.category.activity, 0);
  const over = lines.filter((line) => line.month < monthOf(today));
  const counted = over.filter(
    (line) => firstMonth !== null && line.month >= firstMonth,
  );
  const [from] = counted;
  const to = counted.at(-1);
  const trend = {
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
  };
  return { trend, notAveraged: over.length - counted.length };
}

/** The answer, from what the adapter read of each category. */
export function describeTrend(
  series: readonly CategorySeries[],
  format: BudgetFormat,
  { today, missing }: { readonly today: string; readonly missing: number },
): GetCategoryTrendOutput {
  const [only, another] = series;
  const single = another === undefined ? only : undefined;
  const whole = single ?? together(series);
  const { trend, notAveraged } = trendOf(whole, format, today);
  const categories = series.map((one) => ({
    ...one.category,
    ...trendOf(one, format, today).trend,
  }));
  const answer = {
    currency: currencyOf(format),
    ...(single === undefined ? {} : { category: single.category }),
    ...trend,
    ...(single === undefined ? { categories } : {}),
    leftOut: leftOutOf([
      {
        what: "months before the budget starts",
        count: missing,
        why: MISSING_MONTHS,
      },
      {
        what: "listed months not in the average",
        count: notAveraged,
        why: whyNotAveraged(whole.firstMonth !== null, single !== undefined),
      },
    ]),
  };
  return single === undefined
    ? checkFits(answer, "Ask for fewer months, or fewer categories.")
    : answer;
}

function whyNotAveraged(hasTransactions: boolean, single: boolean): string {
  if (single) {
    return hasTransactions
      ? "They are before the category's first transaction."
      : "The category has no transaction in an on-budget account.";
  }
  return hasTransactions
    ? "They are before the first transaction of any of the categories. Each one's average says the months it covers."
    : "None of the categories has a transaction in an on-budget account.";
}

export const getCategoryTrend = defineTool({
  name: "get_category_trend",
  title: "Show categories over time",
  description:
    "Shows one category, or several side by side, month by month: what was spent (or received), what was budgeted, and the balance, with the total and the monthly average. The last twelve months unless given `start` and `end`. For one month's categories, use get_budget_month; for spending by payee or account, or without some of it, get_spending_summary.",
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
      const wantedOnes = pickAll(
        categories,
        wanted,
        "category",
        MAX_CATEGORIES,
      );
      const now = today();
      const all = await reader.budgetMonths();
      const { months, missing } = monthWindow(all, asked, now);
      const read: BudgetMonth[] = [];
      for (const month of months) read.push(await reader.budgetMonth(month));
      const accounts = await reader.accounts();
      const [first, another] = wantedOnes;
      const rows = await reader.transactions(
        first !== undefined && another === undefined
          ? { categoryId: first.id }
          : {},
      );
      const series = wantedOnes.map((category) => ({
        category,
        lines: linesOf(read, category.id),
        firstMonth: firstMonthOf(category.id, accounts, rows),
      }));
      return describeTrend(series, await reader.format(), {
        today: now,
        missing,
      });
    }),
});
