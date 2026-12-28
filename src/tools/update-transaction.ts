// update_transaction: changes the account, day, amount, payee or notes of
// one transaction. The call says what the transaction is now, whole, and
// the adapter refuses it if it isn't that, or if the change would touch
// another row (src/actual/edit-rules.ts, decision 0028).

import * as z from "zod";
import type { TransactionFields } from "../actual/index.js";
import {
  currentSchema,
  stateOf,
  transactionIdInput,
} from "./current-transaction.js";
import { defineChange, ON_YES } from "./define-change.js";
import { currencyOf, currencySchema } from "./money.js";
import { namedInput, pick } from "./named.js";
import {
  amountInput,
  centsOf,
  checkDay,
  checkOnePayee,
  dayInput,
  directionInput,
  newPayeeInput,
  notesInput,
  payeeAsked,
  payeeInput,
  withMade,
} from "./transaction-input.js";
import { describer, transactionSchema } from "./transaction-row.js";
import { ToolFailure } from "./types.js";

const changesSchema = z
  .strictObject({
    account: namedInput("account").optional(),
    date: dayInput.optional(),
    amount: amountInput.optional(),
    direction: directionInput
      .optional()
      .describe(
        "`out` for money spent, `in` for money received. Always with `amount`.",
      ),
    payee: payeeInput.nullable().optional(),
    newPayee: newPayeeInput.optional(),
    notes: notesInput
      .nullable()
      .optional()
      .describe("Replaces all of its notes; null for none."),
  })
  .describe("Only what should change: what is left out stays as it is.");

const input = z.strictObject({
  transactionId: transactionIdInput,
  current: currentSchema,
  changes: changesSchema,
});

const output = z.strictObject({
  currency: currencySchema,
  changed: z
    .boolean()
    .describe("False when it was so already: nothing was changed."),
  previous: transactionSchema.describe(
    "As it was before this call: what to ask for to put it back.",
  ),
  transaction: transactionSchema.describe("As it is in Actual now."),
});

/** What is wrong with the changes by themselves, before a budget is opened. */
function checkChanges(
  changes: z.output<typeof changesSchema>,
  today: string,
): void {
  if (Object.values(changes).every((value) => value === undefined)) {
    throw new ToolFailure("invalid-request", "Say what to change.");
  }
  if ((changes.amount === undefined) !== (changes.direction === undefined)) {
    throw new ToolFailure(
      "invalid-request",
      "Give `amount` and `direction` together.",
    );
  }
  checkOnePayee(changes);
  if (changes.date !== undefined) checkDay(changes.date, today);
}

export const updateTransaction = defineChange({
  name: "update_transaction",
  title: "Change a transaction",
  description: `Changes the account, day, amount, payee or notes of one transaction, and answers with it as it was and as saved. ${ON_YES} For the category use update_transaction_category; for the cleared state, update_transactions_cleared; to link it to a schedule, update_transaction_schedule. Not for transfers between accounts, nor for a split as a whole; of a part of a split only the payee and notes, and of a reconciled transaction only the notes.`,
  input,
  output,
  destructive: true,
  idempotent: true,
  repeat: { by: "expected-state", states: ["transactionId", "current"] },
  run: async ({ transactionId, current, changes }, { budget, today }) => {
    checkChanges(changes, today());
    return budget.edit(async (open) => {
      const accounts = await open.accounts();
      const groups = await open.categoryGroups();
      const payees = await open.payees();
      const format = await open.format();
      const { account, date, amount, direction, notes } = changes;
      const payee = payeeAsked(changes, payees);
      const to: TransactionFields = {
        ...(account === undefined
          ? {}
          : { accountId: pick(accounts, account, "account").id }),
        ...(date === undefined ? {} : { date }),
        ...(amount === undefined || direction === undefined
          ? {}
          : { amount: centsOf(amount, direction, format) }),
        ...(payee === undefined ? {} : { payee }),
        ...(notes === undefined ? {} : { notes }),
      };
      const { transaction, previous, changed } = await open.updateTransaction({
        transactionId,
        current: stateOf(current, { accounts, groups, payees }),
        to,
      });
      // Nothing is read after the change: a failure then would look like
      // one of the change.
      const describe = describer({
        accounts,
        groups,
        payees: withMade(payees, payee, transaction.payeeId),
        format,
      });
      return {
        currency: currencyOf(format),
        changed,
        previous: describe(previous),
        transaction: describe(transaction),
      };
    });
  },
});
