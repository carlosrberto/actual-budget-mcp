// What a call says a transaction is now, before it changes or deletes it
// (decision 0028). All of it is asked for: the adapter refuses the change
// if any of it isn't so (src/actual/edit-rules.ts), so nothing is lost that
// the call, and whoever was asked to allow it, didn't see.

import * as z from "zod";
import type {
  Account,
  CategoryGroup,
  Payee,
  TransactionState,
} from "../actual/index.js";
import { namedInput, pick } from "./named.js";
import { daySchema } from "./periods.js";

export const transactionIdInput = z
  .string()
  .min(1)
  .max(100)
  .describe("The transaction's `id`, from search_transactions.");

export const currentSchema = z
  .strictObject({
    account: namedInput("account"),
    date: daySchema,
    amountCents: z
      .int()
      .describe(
        "Its `amount.cents`, as search_transactions gives it: negative is money out.",
      ),
    payee: namedInput("payee").nullable().describe("Null if it has none."),
    category: namedInput("category")
      .nullable()
      .describe("Null if it has none."),
    notes: z.string().nullable().describe("Exactly, or null if it has none."),
  })
  .describe(
    "The transaction as it is now, each field as search_transactions gives it (the id instead of a name that several share). If any of it isn't so, nothing is changed.",
  );

/** What the names in `current` mean in this budget. */
export function stateOf(
  current: z.output<typeof currentSchema>,
  budget: {
    readonly accounts: readonly Account[];
    readonly groups: readonly CategoryGroup[];
    readonly payees: readonly Payee[];
  },
): TransactionState {
  const categories = budget.groups.flatMap((group) => group.categories);
  const { account, date, amountCents, payee, category, notes } = current;
  return {
    accountId: pick(budget.accounts, account, "account").id,
    date,
    amount: amountCents,
    payeeId: payee === null ? null : pick(budget.payees, payee, "payee").id,
    categoryId:
      category === null ? null : pick(categories, category, "category").id,
    notes,
  };
}
