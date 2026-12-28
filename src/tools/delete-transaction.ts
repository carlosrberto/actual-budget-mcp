// delete_transaction: removes one transaction. Actual keeps no way to bring
// it back (decision 0028), so the call says all of what it deletes, the
// adapter refuses it if the transaction isn't that
// (src/actual/edit-rules.ts), and the answer has it as it was.

import * as z from "zod";
import {
  currentSchema,
  stateOf,
  transactionIdInput,
} from "./current-transaction.js";
import { defineChange } from "./define-change.js";
import { currencyOf, currencySchema } from "./money.js";
import { describer, transactionSchema } from "./transaction-row.js";

const input = z.strictObject({
  transactionId: transactionIdInput,
  current: currentSchema,
});

const output = z.strictObject({
  currency: currencySchema,
  deleted: z
    .boolean()
    .describe("False when it was deleted already: nothing was deleted now."),
  transaction: transactionSchema
    .nullable()
    .describe("What was deleted, as it was. Null when it was deleted already."),
});

export const deleteTransaction = defineChange({
  name: "delete_transaction",
  title: "Delete a transaction",
  description:
    "Deletes one transaction of the person's budget, and answers with what it was. It can't be brought back, only added again. Only when the person asks for it: show it to them first. To correct one, use update_transaction. Not for transfers between accounts, splits, nor reconciled transactions.",
  input,
  output,
  destructive: true,
  idempotent: true,
  repeat: { by: "expected-state", states: ["transactionId", "current"] },
  run: ({ transactionId, current }, { budget }) =>
    budget.edit(async (open) => {
      const accounts = await open.accounts();
      const groups = await open.categoryGroups();
      const payees = await open.payees();
      const format = await open.format();
      const { previous } = await open.deleteTransaction({
        transactionId,
        current: stateOf(current, { accounts, groups, payees }),
      });
      // Nothing is read after the change: a failure then would look like
      // one of the change.
      const describe = describer({ accounts, groups, payees, format });
      return {
        currency: currencyOf(format),
        deleted: previous !== null,
        transaction: previous === null ? null : describe(previous),
      };
    }),
});
