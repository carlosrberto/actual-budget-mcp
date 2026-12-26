// reconcile_account: locks an account's cleared transactions and sets when
// it was last reconciled, as "Lock transactions" in Actual's app does
// (decision 0035). The call says the bank's balance and how many it will
// lock, and the adapter refuses it if either isn't so
// (src/actual/reconcile-rules.ts).

import * as z from "zod";
import {
  balanceCents,
  bankBalanceInput,
  describeStanding,
  lastReconciledSchema,
  standingFields,
} from "./account-standing.js";
import { defineChange } from "./define-change.js";
import { currencyOf, currencySchema } from "./money.js";
import { namedInput, pick } from "./named.js";

const input = z.strictObject({
  account: namedInput("account"),
  bankBalance: bankBalanceInput,
  toLockCount: z
    .int()
    .min(0)
    .describe(
      "How many transactions it will lock: `toLockCount` as get_account_reconciliation gives it, a split as one. If it isn't so by now, nothing is changed.",
    ),
});

const output = z.strictObject({
  currency: currencySchema,
  changed: z
    .boolean()
    .describe(
      "False when this call changed nothing, as none was left to lock: an earlier call that got no answer did it, or someone else. `lastReconciled` says when.",
    ),
  lockedCount: z
    .int()
    .describe("How many this call locked, a split as one with its parts."),
  previousLastReconciled: lastReconciledSchema.describe(
    "`lastReconciled` as it was before this call.",
  ),
  ...standingFields,
});

export const reconcileAccount = defineChange({
  name: "reconcile_account",
  title: "Reconcile an account with its bank",
  description:
    "Reconciles one account: if its cleared balance equals the bank's current balance, locks every cleared transaction not reconciled yet, a split with all its parts, and sets the last reconciled date. Otherwise it changes nothing, and the error says the difference. Only when the person asks for it: first show them get_account_reconciliation with the bank's balance, and how many it will lock, since only Actual's app can unlock them, one at a time. It never makes up a difference: look first for a transaction missing, wrong or not marked cleared; if the person agrees to an adjustment, add it with create_transaction as cleared, read the account again, then reconcile. With nothing to lock (0), only the date is set. Not for closed accounts.",
  input,
  output,
  destructive: true,
  // With none to lock, each call sets the date again.
  idempotent: false,
  run: ({ account: wanted, bankBalance, toLockCount }, { budget }) =>
    budget.edit(async (open) => {
      const account = pick(await open.accounts(), wanted, "account");
      const format = await open.format();
      const { now, ...done } = await open.reconcileAccount({
        accountId: account.id,
        bankBalance: balanceCents(bankBalance),
        toLockCount,
      });
      return {
        currency: currencyOf(format),
        ...done,
        ...describeStanding(account, now, format),
      };
    }),
});
