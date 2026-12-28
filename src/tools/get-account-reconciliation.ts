// get_account_reconciliation: where one account stands against its bank, as
// Actual's reconcile menu and message show it (26.12.0,
// packages/desktop-client/src/components/accounts/Reconcile.tsx), and how
// many transactions reconciling would lock (decision 0035).

import * as z from "zod";
import {
  bankBalanceInput,
  describeStanding,
  differenceSchema,
  standingFields,
} from "./account-standing.js";
import { defineTool, READS_ONLY } from "./define-tool.js";
import { currencyOf, currencySchema, money, signedCents } from "./money.js";
import { namedInput, pick } from "./named.js";

const input = z.strictObject({
  account: namedInput("account"),
  bankBalance: bankBalanceInput
    .optional()
    .describe(
      `${bankBalanceInput.description} With it, the answer has the difference.`,
    ),
});

const output = z.strictObject({
  currency: currencySchema,
  ...standingFields,
  closed: z.boolean().describe("A closed account can't be reconciled."),
  difference: differenceSchema.optional(),
});

export const getAccountReconciliation = defineTool({
  name: "get_account_reconciliation",
  title: "Check an account against its bank",
  description:
    "Says where one account stands against its bank: its cleared and uncleared balances, how many cleared transactions reconciling would lock (`toLockCount`), and when it was last reconciled. Given the bank's balance, which only the person or their bank can say, also the difference. It is the balance now: every cleared transaction counts, whatever its date, so not a past statement's closing balance. It changes nothing. To find what makes a difference, compare the statement's lines with get_statement_comparison.",
  input,
  output,
  hints: READS_ONLY,
  run: ({ account: wanted, bankBalance }, { budget }) =>
    budget.read(async (reader) => {
      const account = pick(await reader.accounts(), wanted, "account");
      const standing = await reader.accountReconciliation(account.id);
      const format = await reader.format();
      return {
        currency: currencyOf(format),
        ...describeStanding(account, standing, format),
        closed: account.closed,
        ...(bankBalance === undefined
          ? {}
          : {
              difference: money(
                signedCents(bankBalance, format) - standing.clearedBalance,
                format,
              ),
            }),
      };
    }),
});
