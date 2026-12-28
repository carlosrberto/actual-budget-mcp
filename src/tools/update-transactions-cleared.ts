// update_transactions_cleared: marks several transactions cleared, or
// uncleared, in one call: all of them or none (decision 0033). The call says
// the day and the amount of each, what a statement's line has, and the
// adapter refuses them all if one isn't so (src/actual/cleared-rules.ts). The
// rest of a transaction isn't asked for: nothing of it can be lost here.

import * as z from "zod";
import { checkList, MAX_CLEARED } from "../actual/cleared-rules.js";
import { transactionIdInput } from "./current-transaction.js";
import { defineChange, ON_YES } from "./define-change.js";
import { currencyOf, currencySchema } from "./money.js";
import { daySchema } from "./periods.js";
import { describer, transactionSchema } from "./transaction-row.js";

const input = z.strictObject({
  cleared: z
    .boolean()
    .describe("What all of them should be: true for cleared, false for not."),
  transactions: z
    .array(
      z.strictObject({
        transactionId: transactionIdInput.describe(
          "The transaction's `id`, from search_transactions; for a split, the `split.id` its parts share.",
        ),
        date: daySchema.describe("Its day now, YYYY-MM-DD."),
        amountCents: z
          .int()
          .describe(
            "Its `amount.cents` now: negative is money out. For a split, the whole's: `split.amount.cents`, the same on each of its parts.",
          ),
      }),
    )
    .min(1)
    .max(MAX_CLEARED)
    .describe(
      "Each one once, with its day and amount as search_transactions gives them. If any isn't so, none is changed.",
    ),
});

const output = z.strictObject({
  currency: currencySchema,
  changedCount: z.int().describe("How many this call changed."),
  transactions: z
    .array(
      z.strictObject({
        changed: z
          .boolean()
          .describe("False when it was so already; true when it was not."),
        transaction: transactionSchema.describe(
          "As it is in Actual now; a split as its whole.",
        ),
      }),
    )
    .describe("In the order asked."),
});

export const updateTransactionsCleared = defineChange({
  name: "update_transactions_cleared",
  title: "Mark transactions cleared or uncleared",
  description: `Marks 1 to ${MAX_CLEARED} transactions as cleared (the bank has them), or all of them as uncleared, and answers with each as saved. All or none: if one can't be changed, none is, and the error says which, by its place in the list from 0, and why. ${ON_YES} A split is marked as a whole; each side of a transfer has its own state. Not for reconciled transactions. To lock them once the balance is the bank's, use reconcile_account.`,
  input,
  output,
  destructive: true,
  idempotent: true,
  repeat: { by: "expected-state", states: ["transactions"] },
  run: async ({ cleared, transactions }, { budget }) => {
    const asked = {
      cleared,
      transactions: transactions.map(({ amountCents, ...rest }) => ({
        ...rest,
        amount: amountCents,
      })),
    };
    checkList(asked);
    return budget.edit(async (open) => {
      const accounts = await open.accounts();
      const groups = await open.categoryGroups();
      const payees = await open.payees();
      const format = await open.format();
      // Nothing is read after the change: a failure then would look like
      // one of the change.
      const written = await open.setCleared(asked);
      const describe = describer({ accounts, groups, payees, format });
      return {
        currency: currencyOf(format),
        changedCount: written.filter(({ changed }) => changed).length,
        transactions: written.map(({ changed, transaction }) => ({
          changed,
          transaction: describe(transaction),
        })),
      };
    });
  },
});
