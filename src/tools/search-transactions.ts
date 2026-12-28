// search_transactions: the transactions that match every filter given,
// newest first as the app lists them, a page at a time, with totals over
// every match. A split is listed as its children, never as its parent
// and children both, and a text also matches the notes of the split a
// child belongs to, which the child itself doesn't have.
//
// "Uncategorized" is the app's own list of that name (26.12.0,
// `uncategorizedTransactions` in packages/desktop-client/src/queries):
// on budget, with no category, and not a transfer to another on-budget
// account.

import * as z from "zod";
import type { Transaction } from "../actual/index.js";
import { defineTool, READS_ONLY } from "./define-tool.js";
import {
  type AppliedFilters,
  appliedFiltersSchema,
  filterInput,
  filtersOf,
} from "./filters.js";
import {
  currencyOf,
  currencySchema,
  type Money,
  money,
  moneySchema,
} from "./money.js";
import { namer } from "./named.js";
import { nextOffsetSchema, pageInput, pageOf } from "./paging.js";
import { type DayRange, daySchema, openRange } from "./periods.js";
import { sumOf } from "./spending.js";
import { contains } from "./text.js";
import {
  describer,
  type NamedBudget,
  transactionSchema,
} from "./transaction-row.js";
import { ToolFailure } from "./types.js";

const centsInput = z.int().min(0).optional();

const input = z.strictObject({
  start: daySchema
    .optional()
    .describe("First day, YYYY-MM-DD, included. Default: no limit."),
  end: daySchema
    .optional()
    .describe(
      "Last day, YYYY-MM-DD, included. Default: no limit, so future-dated ones are listed too.",
    ),
  ...filterInput,
  uncategorized: z
    .boolean()
    .default(false)
    .describe(
      "Only those Actual lists as uncategorized: on budget, no category, and not a transfer between on-budget accounts. Not with `category` or `categoryGroup`.",
    ),
  text: z
    .string()
    .min(1)
    .optional()
    .describe(
      "Only those whose payee or notes contain this text; case and accents don't matter.",
    ),
  direction: z
    .enum(["in", "out"])
    .optional()
    .describe("Only money in (positive) or money out (negative)."),
  minCents: centsInput.describe(
    "Smallest size, in integer hundredths of the currency unit, sign ignored: 5000 is 50.00.",
  ),
  maxCents: centsInput.describe("Largest size, in the same way."),
  cleared: z
    .boolean()
    .optional()
    .describe("Only cleared ones (true) or uncleared ones (false)."),
  ...pageInput(50, 100),
});

type Asked = z.output<typeof input>;

const output = z.strictObject({
  currency: currencySchema,
  filters: appliedFiltersSchema,
  transactions: z.array(transactionSchema),
  totals: z
    .strictObject({
      count: z.int(),
      in: moneySchema,
      out: moneySchema,
      net: moneySchema,
    })
    .describe(
      "Over every match, listed here or not. They add up what matches, transfers and starting balances too, so `out` is not spending: get_spending_summary has that.",
    ),
  nextOffset: nextOffsetSchema,
});

export type SearchTransactionsOutput = z.infer<typeof output>;

interface Search {
  matches(row: Transaction): boolean;
  readonly applied: AppliedFilters | undefined;
}

/** The rows' filter; a name that matches nothing, or several, fails here. */
export function matcher(
  budget: NamedBudget,
  asked: Omit<Asked, "start" | "end" | "limit" | "offset">,
): Search {
  if (
    asked.uncategorized &&
    (asked.category ?? asked.categoryGroup) !== undefined
  ) {
    throw new ToolFailure(
      "invalid-request",
      "Ask for a category or for uncategorized ones, not both.",
    );
  }
  const { minCents = 0, maxCents = Number.POSITIVE_INFINITY } = asked;
  if (minCents > maxCents) {
    throw new ToolFailure(
      "invalid-request",
      "`minCents` is more than `maxCents`.",
    );
  }
  const { accounts, payees } = budget;
  const filters = filtersOf(budget, asked);
  const offBudget = new Set(
    accounts.filter((account) => account.offBudget).map(({ id }) => id),
  );
  const payeeOf = namer(payees);
  const { text, direction, cleared } = asked;

  const isUncategorized = (row: Transaction) =>
    row.categoryId === null &&
    !offBudget.has(row.accountId) &&
    (row.transferAccountId === null || offBudget.has(row.transferAccountId));
  const hasText = (row: Transaction, wanted: string) =>
    [payeeOf(row.payeeId)?.name, row.notes, row.parentNotes].some(
      (field) => field != null && contains(field, wanted),
    );

  const matches = (row: Transaction) =>
    filters.matches(row) &&
    (!asked.uncategorized || isUncategorized(row)) &&
    (direction === undefined ||
      (direction === "in" ? row.amount > 0 : row.amount < 0)) &&
    Math.abs(row.amount) >= minCents &&
    Math.abs(row.amount) <= maxCents &&
    (cleared === undefined || row.cleared === cleared) &&
    (text === undefined || hasText(row, text));
  return { matches, applied: filters.applied };
}

/** The answer, from every row that matched. */
export function describeSearch(
  budget: NamedBudget,
  matches: readonly Transaction[],
  page: { readonly limit: number; readonly offset: number },
  filters?: AppliedFilters,
): SearchTransactionsOutput {
  const { format } = budget;
  const inCurrency = (cents: number): Money => money(cents, format);
  const { items, nextOffset } = pageOf(matches, page);
  return {
    currency: currencyOf(format),
    ...(filters === undefined ? {} : { filters }),
    transactions: items.map(describer(budget)),
    totals: {
      count: matches.length,
      in: inCurrency(sumOf(matches.filter((row) => row.amount > 0))),
      out: inCurrency(sumOf(matches.filter((row) => row.amount < 0))),
      net: inCurrency(sumOf(matches)),
    },
    nextOffset,
  };
}

export const searchTransactions = defineTool({
  name: "search_transactions",
  title: "Search transactions",
  description:
    "Finds transactions by date, account, category, payee, text, size, direction or cleared state, newest first; every filter given must match, and in a list any one does. A split is listed as its parts, never as a whole too. A page at a time: `totals` cover every match, and `nextOffset` continues. For how much was spent, use get_spending_summary: these totals also add up transfers.",
  input,
  output,
  hints: READS_ONLY,
  run: (asked, { budget }) => {
    const range: Partial<DayRange> = openRange(asked);
    return budget.read(async (reader) => {
      const read: NamedBudget = {
        accounts: await reader.accounts(),
        groups: await reader.categoryGroups(),
        payees: await reader.payees(),
        format: await reader.format(),
      };
      const { matches, applied } = matcher(read, asked);
      const rows = await reader.transactions(range);
      return describeSearch(read, rows.filter(matches), asked, applied);
    });
  },
});
