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
      "False when this call wrote nothing: the balance is the bank's and none was left to lock, whatever `toLockCount` said, up to as many as the account has locked. An earlier call that got no answer may have done it, or someone else, even long ago: `lastReconciled` says when.",
    ),
  lockedCount: z
    .int()
    .describe("How many this call locked, a split as one with its parts."),
  matchesBank: z
    .boolean()
    .describe(
      "Whether the cleared balance is the bank's now, after this call. False when someone changed the account in Actual meanwhile: the transactions were locked all the same, so tell the person that the account no longer matches its bank, and show them `clearedBalance`.",
    ),
  previousLastReconciled: lastReconciledSchema.describe(
    "`lastReconciled` as it was before this call.",
  ),
  ...standingFields,
});

export const reconcileAccount = defineChange({
  name: "reconcile_account",
  title: "Reconcile an account with its bank",
  description:
    "Reconciles one account: if its cleared balance equals the bank's current balance, locks every cleared transaction not reconciled yet, a split with all its parts, and sets the last reconciled date. Otherwise it changes nothing, and the error says the difference. Only when the person asks for it, and with the bank's balance from them or their statement, never from an answer of these tools: ask for it if they haven't said it. First show them get_account_reconciliation with the bank's balance, and how many it will lock, since only Actual's app can unlock them, one at a time. It never makes up a difference: look first for a transaction missing, wrong or not marked cleared; if the person agrees to an adjustment, add it with create_transaction as cleared, read the account again, then reconcile. With nothing to lock (0), only the date is set. If the answer's `matchesBank` is false, say so to the person. Not for closed accounts.",
  input,
  output,
  destructive: true,
  // With none to lock, each call sets the date again.
  idempotent: false,
  repeat: {
    by: "expected-state",
    states: ["account", "bankBalance", "toLockCount"],
  },
  run: ({ account: wanted, bankBalance, toLockCount }, { budget }) =>
    budget.edit(async (open) => {
      const account = pick(await open.accounts(), wanted, "account");
      const format = await open.format();
      const balance = balanceCents(bankBalance, format);
      const { now, ...done } = await open.reconcileAccount({
        accountId: account.id,
        bankBalance: balance,
        toLockCount,
      });
      return {
        currency: currencyOf(format),
        ...done,
        matchesBank: now.clearedBalance === balance,
        ...describeStanding(account, now, format),
      };
    }),
});
