// get_spending_summary: how much was spent in a period, and on what. What
// counts as spending is spending.ts's; the rest of the period's rows are
// said in `leftOut`, with their amounts, so nothing disappears silently.

import * as z from "zod";
import { monthOf, monthsFrom } from "../actual/days.js";
import type {
  Account,
  BudgetFormat,
  CategoryGroup,
  Payee,
  Transaction,
} from "../actual/index.js";
import { fitting } from "./answer-size.js";
import { defineTool, READS_ONLY } from "./define-tool.js";
import {
  type AskedFilters,
  appliedFiltersSchema,
  filterInput,
  filtersOf,
} from "./filters.js";
import { leftOutOf, leftOutSchema } from "./left-out.js";
import { currencyOf, currencySchema, money, moneySchema } from "./money.js";
import { namer } from "./named.js";
import { type DayRange, daySchema, monthlyRange } from "./periods.js";
import { type Flow, flowIn, sumOf } from "./spending.js";

const GROUPINGS = ["category", "category_group", "payee", "account"] as const;
type Grouping = (typeof GROUPINGS)[number];

const input = z.strictObject({
  start: daySchema
    .optional()
    .describe(
      "First day, YYYY-MM-DD, included. Default: the first day of the end's month; with `byMonth`, eleven months earlier.",
    ),
  end: daySchema
    .optional()
    .describe(
      "Last day, YYYY-MM-DD, included. Default: the last day of the current month.",
    ),
  groupBy: z
    .enum(GROUPINGS)
    .default("category")
    .describe("What to break the total down by."),
  byMonth: z
    .boolean()
    .default(false)
    .describe("Also each month's total, and each line's months."),
  ...filterInput,
  limit: z
    .int()
    .min(1)
    .max(200)
    .default(100)
    .describe("How many lines to list at most; the total covers all."),
});

const monthsSchema = z.array(
  z.strictObject({ month: z.string(), amount: moneySchema }),
);

const output = z.strictObject({
  currency: currencySchema,
  start: z.string(),
  end: z.string(),
  groupBy: z.enum(GROUPINGS),
  filters: appliedFiltersSchema,
  total: moneySchema.describe(
    "All the spending in the period that the filters let through. Negative is money spent, as in Actual; refunds are taken off.",
  ),
  months: monthsSchema
    .optional()
    .describe(
      "Only with `byMonth`: the total of every month, oldest first, counting only its days in the period.",
    ),
  lines: z
    .array(
      z.strictObject({
        id: z
          .string()
          .nullable()
          .describe("Null for the spending that has none (uncategorized)."),
        name: z.string().nullable(),
        group: z
          .string()
          .optional()
          .describe("A category's group, when broken down by category."),
        hidden: z
          .literal(true)
          .optional()
          .describe("Only on a category or group hidden in Actual."),
        amount: moneySchema.describe(
          "Negative is money spent. Positive: more came back than was spent.",
        ),
        count: z
          .int()
          .describe("How many transactions, a split's parts each as one."),
        months: monthsSchema
          .optional()
          .describe(
            "Only with `byMonth`: the amount by month, without the months that have nothing.",
          ),
      }),
    )
    .describe("Most spent first. They add up to `total`, but for `leftOut`."),
  leftOut: leftOutSchema,
});

export type GetSpendingSummaryOutput = z.infer<typeof output>;

/** What the adapter read, for one summary. */
export interface SummarizedBudget {
  readonly accounts: readonly Account[];
  readonly groups: readonly CategoryGroup[];
  readonly payees: readonly Payee[];
  readonly format: BudgetFormat;
  readonly rows: readonly Transaction[];
}

interface Label {
  readonly id: string | null;
  readonly name: string | null;
  readonly group?: string;
  readonly hidden?: true;
}

const NONE: Label = { id: null, name: null };

/** How each row is labelled, per grouping. */
function labeller(
  groupBy: Grouping,
  { accounts, groups, payees }: SummarizedBudget,
): (row: Transaction) => Label {
  switch (groupBy) {
    case "account": {
      const accountOf = namer(accounts);
      return (row) => accountOf(row.accountId) ?? NONE;
    }
    case "payee": {
      const payeeOf = namer(payees);
      return (row) => payeeOf(row.payeeId) ?? NONE;
    }
    default: {
      const labels = new Map<string | null, Label>();
      for (const group of groups) {
        for (const category of group.categories) {
          const byGroup = groupBy === "category_group";
          const hidden = group.hidden || (!byGroup && category.hidden);
          labels.set(category.id, {
            ...(byGroup
              ? { id: group.id, name: group.name }
              : { id: category.id, name: category.name, group: group.name }),
            ...(hidden ? { hidden: true as const } : {}),
          });
        }
      }
      return (row) => labels.get(row.categoryId) ?? NONE;
    }
  }
}

const NOT_SPENDING: readonly (readonly [
  Exclude<Flow, "spending">,
  string,
  string,
])[] = [
  ["income", "income", "Money in an income category is not spending."],
  [
    "uncategorized-income",
    "money in with no category",
    "It may be income or a refund: it counts once it has a category in Actual.",
  ],
  [
    "transfer",
    "transfers between the person's own accounts",
    "Moving money between on-budget accounts is not spending.",
  ],
  [
    "uncategorized-transfer",
    "uncategorized transfers with off-budget accounts",
    "A transfer to an off-budget account is spending only once it has a category in Actual.",
  ],
  [
    "starting-balance",
    "starting balances",
    "What an account started with is not spending.",
  ],
  [
    "off-budget",
    "transactions in off-budget accounts",
    "Off-budget (tracking) accounts are outside the budget, so what happens in them is not spending.",
  ],
];

/** What the rows add up to in each of these months. */
function monthly(
  rows: readonly Transaction[],
  months: readonly string[],
  format: BudgetFormat,
) {
  const byMonth = Map.groupBy(rows, (row) => monthOf(row.date));
  return months.map((month) => ({
    month,
    amount: money(sumOf(byMonth.get(month) ?? []), format),
  }));
}

/** Those of the months that have a row. */
function monthsWith(rows: readonly Transaction[], months: readonly string[]) {
  const used = new Set(rows.map((row) => monthOf(row.date)));
  return months.filter((month) => used.has(month));
}

interface AskedSummary extends AskedFilters {
  readonly groupBy: Grouping;
  readonly limit: number;
  readonly byMonth?: boolean;
}

interface Line extends Label {
  readonly cents: number;
  readonly rows: readonly Transaction[];
}

/** The spending by label, most spent first. */
function linesOf(
  spending: readonly Transaction[],
  labelOf: (row: Transaction) => Label,
): readonly Line[] {
  return [...Map.groupBy(spending, (row) => labelOf(row).id).values()]
    .map((rows) => ({
      // Every group has a first row: that is what made it.
      ...labelOf(rows[0] as Transaction),
      cents: sumOf(rows),
      rows,
    }))
    .sort(
      (a, b) =>
        a.cents - b.cents ||
        (a.name ?? "").localeCompare(b.name ?? "", "en-US"),
    );
}

/** The answer, from what the adapter read; a name that `pick` refuses fails. */
export function describeSpending(
  budget: SummarizedBudget,
  range: DayRange,
  { groupBy, limit, byMonth = false, ...asked }: AskedSummary,
): GetSpendingSummaryOutput {
  const { accounts, groups, format, rows } = budget;
  const flowOf = flowIn(accounts, groups);
  const { matches, applied } = filtersOf(budget, asked);
  const byFlow = Map.groupBy(rows.filter(matches), flowOf);
  const spending = byFlow.get("spending") ?? [];
  const filteredOut = rows.filter(
    (row) => !matches(row) && flowOf(row) === "spending",
  );
  const months = byMonth
    ? monthsFrom(monthOf(range.start), monthOf(range.end))
    : [];

  const lines = linesOf(spending, labeller(groupBy, budget));
  const listed = lines
    .slice(0, limit)
    .map(({ cents, rows: own, ...label }) => ({
      ...label,
      amount: money(cents, format),
      count: own.length,
      ...(byMonth
        ? { months: monthly(own, monthsWith(own, months), format) }
        : {}),
    }));

  const answerWith = (shown: typeof listed): GetSpendingSummaryOutput => {
    const unlisted = lines.slice(shown.length);
    return {
      currency: currencyOf(format),
      ...range,
      groupBy,
      ...(applied === undefined ? {} : { filters: applied }),
      total: money(sumOf(spending), format),
      ...(byMonth ? { months: monthly(spending, months, format) } : {}),
      lines: shown,
      leftOut: leftOutOf([
        {
          what: "spending the filters leave out",
          count: filteredOut.length,
          amount: money(sumOf(filteredOut), format),
          why: "With `total`, it is all the spending in the period. Whatever else is left out is counted only within the filters.",
        },
        {
          what: "lines past the limit",
          count: unlisted.length,
          amount: money(
            unlisted.reduce((sum, line) => sum + line.cents, 0),
            format,
          ),
          why:
            shown.length < listed.length
              ? "Not listed, but in the total: the answer would be too long. Ask for fewer months, or filter."
              : "Not listed, but in the total. Raise `limit` to list them.",
        },
        ...NOT_SPENDING.map(([flow, what, why]) => {
          const left = byFlow.get(flow) ?? [];
          return {
            what,
            count: left.length,
            amount: money(sumOf(left), format),
            why,
          };
        }),
      ]),
    };
  };
  return answerWith(byMonth ? [...fitting(listed, answerWith([]))] : listed);
}

export const getSpendingSummary = defineTool({
  name: "get_spending_summary",
  title: "Summarize spending",
  description:
    'Adds up what was spent in a period, by category (the default), category group, payee or account, most spent first, and by month if asked: of everything, only some, or all but some (`exclude`). The current month unless given days. Use it for any "how much did I spend". Refunds with a category are taken off. Transfers are not spending, except one with a category into an off-budget account. Hidden categories and closed accounts do count. `leftOut` says what was not counted, and how much. For spending beside what was budgeted, or a monthly average, use get_category_trend.',
  input,
  output,
  hints: READS_ONLY,
  run: (asked, { budget, today }) => {
    const range = monthlyRange(asked, today(), asked.byMonth);
    return budget.read(async (reader) =>
      describeSpending(
        {
          accounts: await reader.accounts(),
          groups: await reader.categoryGroups(),
          payees: await reader.payees(),
          format: await reader.format(),
          rows: await reader.transactions(range),
        },
        range,
        asked,
      ),
    );
  },
});
