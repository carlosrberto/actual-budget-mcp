// Where an account stands against its bank, as get_account_reconciliation
// and reconcile_account both answer it, and the bank's balance as both take
// it: signed text, in the currency's own units as every amount given is, but
// with a sign, as a balance has no direction.

import * as z from "zod";
import type { AccountReconciliation, BudgetFormat } from "../actual/index.js";
import { money, moneySchema, unsignedCents } from "./money.js";

export const bankBalanceInput = z
  .string()
  .regex(
    /^-?\d{1,10}(\.\d{1,2})?$/,
    'Write the balance as digits, with a point before any decimals, and a minus before money owed: "1250.00", "-87.50".',
  )
  .describe(
    'The account\'s current balance at the bank, as the person says it or their statement shows it. Never copied from `clearedBalance` or any other answer of these tools, which would match by itself with nobody having looked at the bank: if the person hasn\'t given it, ask them. As text in the budget\'s currency, not in cents, without symbol or thousands separator. Positive is money in the account: "1250.00". Negative is money owed: a credit card with 87.50 to pay is "-87.50", even if the bank shows it without a sign.',
  );

/** The cents of a balance, as `bankBalanceInput` lets it through. */
export function balanceCents(balance: string, format: BudgetFormat): number {
  const owed = balance.startsWith("-");
  const cents = unsignedCents(balance.replace("-", ""), format);
  // Not -0, which is another value to some comparisons.
  return owed && cents !== 0 ? -cents : cents;
}

export const lastReconciledSchema = z
  .string()
  .nullable()
  .describe(
    "When it was last reconciled, here or in Actual's app: an instant in UTC. Null if never.",
  );

/** An account's standing, and with the bank's balance the difference. */
export const standingFields = {
  account: z.strictObject({ id: z.string(), name: z.string() }),
  clearedBalance: moneySchema.describe(
    "Every cleared transaction of the account, whatever its date: what must equal the bank's balance. Negative is money owed.",
  ),
  unclearedBalance: moneySchema.describe(
    "Every transaction not cleared: not seen at the bank yet.",
  ),
  toLockCount: z
    .int()
    .describe(
      "Cleared transactions not reconciled yet, which reconciling locks. A split counts as one, however many parts it has.",
    ),
  lastReconciled: lastReconciledSchema,
};

export const differenceSchema = moneySchema.describe(
  "The bank's balance less the cleared balance: 0 when they match. Positive is money in that the cleared transactions lack, negative money out.",
);

export function describeStanding(
  account: { readonly id: string; readonly name: string },
  standing: AccountReconciliation,
  format: BudgetFormat,
) {
  return {
    account: { id: account.id, name: account.name },
    clearedBalance: money(standing.clearedBalance, format),
    unclearedBalance: money(standing.unclearedBalance, format),
    toLockCount: standing.toLockCount,
    lastReconciled: standing.lastReconciled,
  };
}
