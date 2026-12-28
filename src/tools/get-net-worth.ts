// get_net_worth: what every account adds up to at the end of each month, as
// Actual's net worth report computes it (26.12.0,
// net-worth-spreadsheet.ts in packages/desktop-client/src/components/
// reports/spreadsheets/):
//
// - every account counts, off-budget and closed ones too;
// - a split counts as its children, as in the sidebar's totals;
// - a month counts all its rows, future-dated ones in it too;
// - a transfer whose two sides have different dates counts on the later
//   one, so money on its way is not missing from the month between;
// - assets are the accounts above zero that month, debts those below;
// - each account's own balance is what those add up (`accountBalances`),
//   and an account at zero in every month, the one before the first
//   included (`startDate`), is not listed (`hasBalance`).

import * as z from "zod";
import { monthOf } from "../actual/days.js";
import type { Account, BudgetFormat, Transaction } from "../actual/index.js";
import { inSidebarOrder } from "./account-order.js";
import { checkFits } from "./answer-size.js";
import { defineTool, READS_ONLY } from "./define-tool.js";
import { leftOutOf, leftOutSchema } from "./left-out.js";
import { currencyOf, currencySchema, money, moneySchema } from "./money.js";
import { monthRange, monthRangeInput } from "./periods.js";

const input = z.strictObject({
  ...monthRangeInput,
  byAccount: z
    .boolean()
    .default(false)
    .describe("Also each account's balance at the end of each month."),
});

const output = z.strictObject({
  currency: currencySchema,
  months: z
    .array(
      z.strictObject({
        month: z.string(),
        netWorth: moneySchema.describe("At the end of the month."),
        assets: moneySchema.describe("The accounts above zero."),
        debts: moneySchema.describe("The accounts below zero: 0 or negative."),
        change: moneySchema.describe("From the end of the month before."),
      }),
    )
    .describe(
      "Oldest first. The current month counts everything dated in it, later days too.",
    ),
  change: moneySchema.describe("Over all the months listed, the first in."),
  accounts: z
    .strictObject({
      counted: z.int(),
      offBudget: z.int(),
      closed: z.int(),
    })
    .describe(
      "How many accounts are counted: all of them. Of those, how many are off budget, and how many are closed.",
    ),
  balances: z
    .array(
      z.strictObject({
        id: z.string(),
        name: z.string(),
        offBudget: z.boolean(),
        closed: z.boolean(),
        months: z.array(
          z.strictObject({ month: z.string(), balance: moneySchema }),
        ),
      }),
    )
    .optional()
    .describe("Only with `byAccount`. Each month's add up to its `netWorth`."),
  leftOut: leftOutSchema.optional(),
});

export type GetNetWorthOutput = z.infer<typeof output>;

/** The day each row counts from: a transfer's, when its later side is dated. */
export function countingDays(
  rows: readonly Transaction[],
): (row: Transaction) => string {
  const byId = new Map(rows.map((row) => [row.id, row]));
  return (row) => {
    const other =
      row.transferId === null ? undefined : byId.get(row.transferId);
    const pair =
      other !== undefined &&
      other.transferId === row.id &&
      other.accountId !== row.accountId &&
      other.amount + row.amount === 0;
    return pair && other.date > row.date ? other.date : row.date;
  };
}

/** The answer, from every account and every row of the budget. */
export function describeNetWorth(
  accounts: readonly Account[],
  allRows: readonly Transaction[],
  months: readonly string[],
  format: BudgetFormat,
  byAccount = false,
): GetNetWorthOutput {
  const known = new Set(accounts.map((account) => account.id));
  const rows = allRows.filter((row) => known.has(row.accountId));
  const dayOf = countingDays(rows);
  const balances = new Map<string, number>();
  const add = (row: Transaction) =>
    balances.set(
      row.accountId,
      (balances.get(row.accountId) ?? 0) + row.amount,
    );
  const byMonth = Map.groupBy(rows, (row) => monthOf(dayOf(row)));
  const [first = ""] = months;
  for (const [month, members] of byMonth) {
    if (month < first) members.forEach(add);
  }
  const total = () => [...balances.values()].reduce((a, b) => a + b, 0);
  const before = total();
  let last = before;
  // From the end of the month before the first.
  const history = new Map(
    accounts.map(({ id }) => [id, [balances.get(id) ?? 0]]),
  );
  const lines = months.map((month) => {
    (byMonth.get(month) ?? []).forEach(add);
    for (const [id, ends] of history) ends.push(balances.get(id) ?? 0);
    const netWorth = total();
    const assets = [...balances.values()]
      .filter((balance) => balance > 0)
      .reduce((a, b) => a + b, 0);
    const change = netWorth - last;
    last = netWorth;
    return {
      month,
      netWorth: money(netWorth, format),
      assets: money(assets, format),
      debts: money(netWorth - assets, format),
      change: money(change, format),
    };
  });
  const answer = {
    currency: currencyOf(format),
    months: lines,
    change: money(last - before, format),
    accounts: {
      counted: accounts.length,
      offBudget: accounts.filter((account) => account.offBudget).length,
      closed: accounts.filter((account) => account.closed).length,
    },
  };
  if (!byAccount) return answer;
  return checkFits(
    { ...answer, ...describeBalances(accounts, history, months, format) },
    "Ask for fewer months, or without `byAccount`.",
  );
}

/** Each account's balance at the end of each month, as list_accounts orders them. */
function describeBalances(
  accounts: readonly Account[],
  history: ReadonlyMap<string, readonly number[]>,
  months: readonly string[],
  format: BudgetFormat,
): Pick<GetNetWorthOutput, "balances" | "leftOut"> {
  const endsOf = (account: Account) => history.get(account.id) ?? [];
  const listed = inSidebarOrder(accounts).filter((account) =>
    endsOf(account).some((cents) => cents !== 0),
  );
  const balances = listed.map((account) => ({
    id: account.id,
    name: account.name,
    offBudget: account.offBudget,
    closed: account.closed,
    months: months.map((month, index) => ({
      month,
      balance: money(endsOf(account)[index + 1] ?? 0, format),
    })),
  }));
  return {
    balances,
    leftOut: leftOutOf([
      {
        what: "accounts not in `balances`",
        count: accounts.length - listed.length,
        why: "They are at zero at the end of every month listed, and of the one before.",
      },
    ]),
  };
}

export const getNetWorth = defineTool({
  name: "get_net_worth",
  title: "Show net worth",
  description:
    "Shows net worth at the end of each month, with assets, debts and the change, as Actual's net worth report computes it: every account, off-budget and closed ones too; with `byAccount`, each account's balance too. The last twelve months unless given `start` and `end`. For each account's balance now, use list_accounts.",
  input,
  output,
  hints: READS_ONLY,
  run: (asked, { budget, today }) => {
    const months = monthRange(asked, today());
    return budget.read(async (reader) =>
      describeNetWorth(
        await reader.accounts(),
        // To the end of time: a transfer's later side may be past `end`.
        await reader.transactions({}),
        months,
        await reader.format(),
        asked.byAccount,
      ),
    );
  },
});
