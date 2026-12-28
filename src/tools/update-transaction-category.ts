// update_transaction_category: sets, changes or clears the category of one
// transaction. The call says which category it replaces, and the adapter
// refuses it if the transaction has another by then
// (src/actual/write-rules.ts): so a category nobody mentioned is never
// lost, and an answer has what it takes to put the old one back.

import * as z from "zod";
import { defineChange, ON_YES } from "./define-change.js";
import { currencyOf, currencySchema } from "./money.js";
import { namedInput, namedSchema, namer, pick } from "./named.js";
import { describer, transactionSchema } from "./transaction-row.js";

const input = z.strictObject({
  transactionId: z
    .string()
    .min(1)
    .max(100)
    .describe(
      "The transaction's `id`, from search_transactions; for a split, the id of one of its parts.",
    ),
  category: namedInput("category")
    .nullable()
    .describe(
      "The category it should have: an id or exact name (list_categories), or null for none.",
    ),
  currentCategory: namedInput("category")
    .nullable()
    .describe(
      "The category it has now, as search_transactions gives it, or null if it has none. If it has another, nothing is changed.",
    ),
});

const output = z.strictObject({
  currency: currencySchema,
  changed: z
    .boolean()
    .describe("False when it had that category already: nothing was changed."),
  previousCategory: namedSchema
    .nullable()
    .describe(
      "What it had before this call. To undo it, call again with the two categories swapped.",
    ),
  transaction: transactionSchema.describe("As it is in Actual now."),
});

export const updateTransactionCategory = defineChange({
  name: "update_transaction_category",
  title: "Change a transaction's category",
  description: `Sets, replaces or clears the category of one transaction, or of one part of a split, and answers with it as saved. ${ON_YES} For anything else of a transaction, use update_transaction. No rule is made from it in Actual.`,
  input,
  output,
  destructive: true,
  idempotent: true,
  repeat: {
    by: "expected-state",
    states: ["transactionId", "currentCategory"],
  },
  run: (asked, { budget }) =>
    budget.edit(async (open) => {
      const accounts = await open.accounts();
      const groups = await open.categoryGroups();
      const payees = await open.payees();
      const format = await open.format();
      const categories = groups.flatMap((group) => group.categories);
      const idOf = (wanted: string | null) =>
        wanted === null ? null : pick(categories, wanted, "category").id;
      const from = idOf(asked.currentCategory);
      const to = idOf(asked.category);
      // Nothing is read after the change: a failure then would look like
      // one of the change.
      const { transaction, changed } = await open.setCategory({
        transactionId: asked.transactionId,
        from,
        to,
      });
      return {
        currency: currencyOf(format),
        changed,
        previousCategory: namer(categories)(changed ? from : to),
        transaction: describer({ accounts, groups, payees, format })(
          transaction,
        ),
      };
    }),
});
