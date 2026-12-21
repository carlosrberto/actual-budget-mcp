// list_accounts: the budget's accounts with their balances, as the
// accounts list in Actual's sidebar shows them (26.12.0,
// packages/desktop-client/src/components/sidebar/Accounts.tsx): on-
// budget accounts, then off-budget ones, then, folded away, the closed
// ones; each with its balance, and the sidebar's "All accounts", "On
// budget" and "Off budget" totals. The closed accounts' total is the
// app's too, but shown on its mobile accounts page
// (mobile/accounts/AccountsPage.tsx), not in the sidebar, where
// "Closed accounts" is a heading with no balance. The order within each
// is the adapter's, which is Actual's (`sort_order`, then name).
//
// Closed accounts are left out unless asked for, as the sidebar folds
// them away, and the answer says how many were left out and why.
// Deleted accounts are never listed (Actual's API drops them), and
// Actual has no hidden accounts, only closed ones.

import * as z from "zod";
import type { Account, AccountTotals, BudgetFormat } from "../actual/index.js";
import { defineTool } from "./define-tool.js";
import { currencyOf, currencySchema, money, moneySchema } from "./money.js";

const input = z.strictObject({
  includeClosed: z
    .boolean()
    .default(false)
    .describe(
      "Also list closed accounts, and their total. Off by default, as Actual's sidebar folds them away.",
    ),
});

const accountSchema = z.strictObject({
  id: z.string().describe("Actual's id for the account."),
  name: z.string(),
  offBudget: z
    .boolean()
    .describe(
      "Off-budget (tracking) accounts are outside the budget: their money is not budgeted, and their activity is not spending.",
    ),
  closed: z.boolean(),
  balance: moneySchema.describe(
    "Every transaction of the account, whatever its date (future-dated ones too), as the app's balance: a split counts as its parent's amount.",
  ),
});

const output = z.strictObject({
  currency: currencySchema,
  accounts: z.array(accountSchema),
  totals: z
    .strictObject({
      all: moneySchema.describe("Every open account."),
      onBudget: moneySchema.describe("Open, on-budget accounts."),
      offBudget: moneySchema.describe("Open, off-budget accounts."),
      closed: moneySchema
        .optional()
        .describe("Closed accounts; only with includeClosed."),
    })
    .describe(
      "As the app's sidebar computes them: a split counts as its children here, so a total differs from the sum of the balances when a split's children don't add up to its parent.",
    ),
  leftOut: z
    .array(
      z.strictObject({
        what: z.string(),
        count: z.int(),
        why: z.string(),
      }),
    )
    .describe("What this answer does not list, and why. Empty if nothing."),
});

export type ListAccountsOutput = z.infer<typeof output>;

/** The answer, from what the adapter read. */
export function describeAccounts(
  accounts: readonly Account[],
  totals: AccountTotals,
  format: BudgetFormat,
  includeClosed: boolean,
): ListAccountsOutput {
  const open = accounts.filter((account) => !account.closed);
  const closed = accounts.filter((account) => account.closed);
  const listed = [
    ...open.filter((account) => !account.offBudget),
    ...open.filter((account) => account.offBudget),
    ...(includeClosed ? closed : []),
  ];
  return {
    currency: currencyOf(format),
    accounts: listed.map((account) => ({
      id: account.id,
      name: account.name,
      offBudget: account.offBudget,
      closed: account.closed,
      balance: money(account.balance, format),
    })),
    totals: {
      all: money(totals.all, format),
      onBudget: money(totals.onBudget, format),
      offBudget: money(totals.offBudget, format),
      ...(includeClosed ? { closed: money(totals.closed, format) } : {}),
    },
    leftOut:
      includeClosed || closed.length === 0
        ? []
        : [
            {
              what: "closed accounts",
              count: closed.length,
              why: "Closed accounts are left out, as Actual's sidebar folds them away, and are in no total here. Call again with includeClosed: true to list them.",
            },
          ],
  };
}

export const listAccounts = defineTool({
  name: "list_accounts",
  title: "List accounts",
  description:
    "Lists the budget's accounts with their current balances, as Actual's sidebar shows them: on-budget accounts first, then off-budget (tracking) ones, with the sidebar's totals. Closed accounts are left out unless includeClosed is true; `leftOut` says what was left out. Every amount comes as integer cents and as text in the budget's currency.",
  input,
  output,
  hints: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  run: ({ includeClosed }, { budget }) =>
    budget.read(async (reader) =>
      describeAccounts(
        await reader.accounts(),
        await reader.accountTotals(),
        await reader.format(),
        includeClosed,
      ),
    ),
});
