// search_transactions: the transactions that match every filter given,
// newest first as the app lists them, a page at a time, with totals over
// every match. A split is listed as its children, never as its parent
// and children both, and a text also matches the notes of the split a
// child belongs to, which the child itself doesn't have.
//
// A row names its account, payee and category without their ids, which
// would be most of the answer: the names are what the filters take. Only
// a name that several share comes with the id, which the filters take
// too.
//
// "Uncategorized" is the app's own list of that name (26.12.0,
// `uncategorizedTransactions` in packages/desktop-client/src/queries):
// on budget, with no category, and not a transfer to another on-budget
// account.

import * as z from "zod";
import type {
  Account,
  BudgetFormat,
  CategoryGroup,
  Payee,
  Transaction,
} from "../actual/index.js";
import { defineTool, READS_ONLY } from "./define-tool.js";
import {
  currencyOf,
  currencySchema,
  type Money,
  money,
  moneySchema,
} from "./money.js";
import { type Kind, namedInput, namer, pick, sharesName } from "./named.js";
import { nextOffsetSchema, pageInput, pageOf } from "./paging.js";
import { type DayRange, daySchema, openRange } from "./periods.js";
import { sumOf } from "./spending.js";
import { contains } from "./text.js";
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
  account: namedInput("account").optional(),
  category: namedInput("category").optional(),
  payee: namedInput("payee").optional(),
  uncategorized: z
    .boolean()
    .default(false)
    .describe(
      "Only those Actual lists as uncategorized: on budget, no category, and not a transfer between on-budget accounts. Not with `category`.",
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

const sharedId = (kind: Kind) =>
  z
    .string()
    .optional()
    .describe(`Only when more than one ${kind} has that name: which it is.`);

const output = z.strictObject({
  currency: currencySchema,
  transactions: z.array(
    z.strictObject({
      id: z.string(),
      date: z.string(),
      amount: moneySchema.describe(
        "Negative is money out, positive money in, as in Actual.",
      ),
      account: z.string().nullable(),
      accountId: sharedId("account"),
      payee: z.string().nullable(),
      payeeId: sharedId("payee"),
      category: z.string().nullable(),
      categoryId: sharedId("category"),
      notes: z.string().nullable(),
      transferTo: z
        .string()
        .optional()
        .describe(
          "Only on a transfer: the other account, whichever way the money went.",
        ),
      transferToId: sharedId("account"),
      split: z
        .strictObject({ id: z.string(), notes: z.string().nullable() })
        .optional()
        .describe(
          "Only on a part of a split: the split it belongs to. Parts of one split share its id.",
        ),
      startingBalance: z
        .literal(true)
        .optional()
        .describe("Only on the row an account started with."),
      cleared: z.boolean(),
      reconciled: z.literal(true).optional(),
    }),
  ),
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

/** What the adapter read, for one search. */
export interface SearchedBudget {
  readonly accounts: readonly Account[];
  readonly groups: readonly CategoryGroup[];
  readonly payees: readonly Payee[];
  readonly format: BudgetFormat;
}

/** The rows' filter; a name that matches nothing, or several, fails here. */
export function matcher(
  budget: SearchedBudget,
  asked: Omit<Asked, "start" | "end" | "limit" | "offset">,
): (row: Transaction) => boolean {
  if (asked.uncategorized && asked.category !== undefined) {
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
  const { accounts, groups, payees } = budget;
  const categories = groups.flatMap((group) => group.categories);
  const idOf = {
    account: asked.account && pick(accounts, asked.account, "account").id,
    category: asked.category && pick(categories, asked.category, "category").id,
    payee: asked.payee && pick(payees, asked.payee, "payee").id,
  };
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

  return (row) =>
    (idOf.account === undefined || row.accountId === idOf.account) &&
    (idOf.category === undefined || row.categoryId === idOf.category) &&
    (idOf.payee === undefined || row.payeeId === idOf.payee) &&
    (!asked.uncategorized || isUncategorized(row)) &&
    (direction === undefined ||
      (direction === "in" ? row.amount > 0 : row.amount < 0)) &&
    Math.abs(row.amount) >= minCents &&
    Math.abs(row.amount) <= maxCents &&
    (cleared === undefined || row.cleared === cleared) &&
    (text === undefined || hasText(row, text));
}

/** The answer, from every row that matched. */
export function describeSearch(
  budget: SearchedBudget,
  matches: readonly Transaction[],
  page: { readonly limit: number; readonly offset: number },
): SearchTransactionsOutput {
  const { accounts, groups, payees, format } = budget;
  const inCurrency = (cents: number): Money => money(cents, format);
  const accountOf = namer(accounts);
  const payeeOf = namer(payees);
  const categories = groups.flatMap((group) => group.categories);
  const categoryOf = namer(categories);
  const sharedAccount = sharesName(accounts);
  const sharedPayee = sharesName(payees);
  const sharedCategory = sharesName(categories);
  const { items, nextOffset } = pageOf(matches, page);
  return {
    currency: currencyOf(format),
    transactions: items.map((row) => {
      const account = accountOf(row.accountId);
      const payee = payeeOf(row.payeeId);
      const category = categoryOf(row.categoryId);
      const other = accountOf(row.transferAccountId);
      return {
        id: row.id,
        date: row.date,
        amount: inCurrency(row.amount),
        account: account?.name ?? null,
        ...(sharedAccount(account) ? { accountId: account?.id } : {}),
        payee: payee?.name ?? null,
        ...(sharedPayee(payee) ? { payeeId: payee?.id } : {}),
        category: category?.name ?? null,
        ...(sharedCategory(category) ? { categoryId: category?.id } : {}),
        notes: row.notes,
        ...(other === null ? {} : { transferTo: other.name }),
        ...(sharedAccount(other) ? { transferToId: other?.id } : {}),
        ...(row.parentId === null
          ? {}
          : { split: { id: row.parentId, notes: row.parentNotes } }),
        ...(row.startingBalance ? { startingBalance: true as const } : {}),
        cleared: row.cleared,
        ...(row.reconciled ? { reconciled: true as const } : {}),
      };
    }),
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
    "Finds transactions by date, account, category, payee, text, size, direction or cleared state, newest first; every filter given must match. A split is listed as its parts, never as a whole too. A page at a time: `totals` cover every match, and `nextOffset` continues. For how much was spent, use get_spending_summary: these totals also add up transfers.",
  input,
  output,
  hints: READS_ONLY,
  run: (asked, { budget }) => {
    const range: Partial<DayRange> = openRange(asked);
    return budget.read(async (reader) => {
      const read: SearchedBudget = {
        accounts: await reader.accounts(),
        groups: await reader.categoryGroups(),
        payees: await reader.payees(),
        format: await reader.format(),
      };
      const matches = matcher(read, asked);
      const rows = await reader.transactions(range);
      return describeSearch(read, rows.filter(matches), asked);
    });
  },
});
