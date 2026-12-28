// reconcile_account: locks an account's cleared transactions and sets when
// it was last reconciled, as "Lock transactions" in Actual's app does
// (decision 0035). The call says the bank's balance and how many it will
// lock, and the adapter refuses it if either isn't so
// (src/actual/reconcile-rules.ts).

import * as z from "zod";
import {
  bankBalanceInput,
  describeStanding,
  lastReconciledSchema,
  standingFields,
} from "./account-standing.js";
import { defineChange, ON_YES } from "./define-change.js";
import { currencyOf, currencySchema, signedCents } from "./money.js";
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
  description: `Locks an account's cleared transactions and sets its last reconciled date, only if its cleared balance is the bank's balance now; otherwise nothing changes, and the error says the difference. ${ON_YES} The bank's balance comes from them or their bank, never from an answer of these tools: ask for it. First show them get_account_reconciliation with that balance, and how many it will lock: only Actual's app can unlock them, one at a time. If there is a difference, find it first: compare a statement with get_statement_comparison, or look for a transaction missing, wrong or not marked cleared. Only as the last step, if the person agrees, add the difference as a cleared create_transaction, read the account again, then reconcile. With nothing to lock (0), only the date is set. If the answer's \`matchesBank\` is false, tell the person. Not for closed accounts.`,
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
      const balance = signedCents(bankBalance, format);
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
