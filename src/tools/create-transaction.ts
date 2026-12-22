// create_transaction: adds one plain transaction to one account. The
// checks that need no clock and no currency are the adapter's, made on
// the copy the change is made in (src/actual/write-rules.ts); here are
// what looks like a mistake; what an argument means is transaction-input.ts.
//
// - A transaction with the same account, day, amount and payee is more
//   often the same one than another: refused until the call says so.

import { createHash } from "node:crypto";
import * as z from "zod";
import type { NewTransaction, Transaction } from "../actual/index.js";
import { defineChange } from "./define-change.js";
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

const input = z.strictObject({
  account: namedInput("account"),
  date: dayInput,
  amount: amountInput,
  direction: directionInput,
  payee: payeeInput.optional(),
  newPayee: newPayeeInput.optional(),
  category: namedInput("category")
    .optional()
    .describe(
      "The category's id or exact name (list_categories). Left out, the transaction is uncategorized; an off-budget account takes none.",
    ),
  notes: notesInput.optional(),
  cleared: z
    .boolean()
    .default(false)
    .describe("Whether the bank has it already."),
  requestKey: z
    .string()
    .min(8)
    .max(100)
    .describe(
      "A new unique text for each transaction to add, such as a UUID. Repeating the same call with the same key never adds a second one; the same key with anything else different is refused.",
    ),
  allowDuplicate: z
    .boolean()
    .default(false)
    .describe(
      "Only after `possible-duplicate`, when the person says it is another transaction.",
    ),
});

const output = z.strictObject({
  currency: currencySchema,
  created: z
    .boolean()
    .describe(
      "False when this request key had added it already: nothing was added now.",
    ),
  transaction: transactionSchema.describe("As it is in Actual now."),
});

/** The id a request's transaction has: the same for the same key, a UUID (version 8). */
export function idOfRequest(requestKey: string): string {
  const hex = createHash("sha256")
    .update(`create_transaction\n${requestKey}`)
    .digest("hex");
  const variant = ((Number.parseInt(hex.charAt(16), 16) & 3) | 8).toString(16);
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `8${hex.slice(13, 16)}`,
    `${variant}${hex.slice(17, 20)}`,
    hex.slice(20, 32),
  ].join("-");
}

/** Refuses one that is there already, by all that is likely to be told of it. */
export function checkDuplicate(
  asked: NewTransaction,
  sameDay: readonly Transaction[],
): void {
  // A repeat: the adapter answers it with the first one.
  if (sameDay.some((row) => row.id === asked.id)) return;
  // A payee yet to be made has no transaction.
  if (asked.payee !== null && "newName" in asked.payee) return;
  const payeeId = asked.payee?.id ?? null;
  const there = sameDay.find(
    (row) => row.amount === asked.amount && row.payeeId === payeeId,
  );
  if (there !== undefined) {
    throw new ToolFailure(
      "possible-duplicate",
      `The account already has a transaction with that day, amount and payee, with the id ${there.id}: nothing was added. Find it with search_transactions on that day and show it to the person: if it is a split, only its parts are listed, each with that id in \`split\`. Only if they say that this is another one, repeat with \`allowDuplicate\`.`,
    );
  }
}

export const createTransaction = defineChange({
  name: "create_transaction",
  title: "Add a transaction",
  description:
    "Adds one transaction to one account of the person's budget, and answers with it as saved. Only when the person asks for it. Not for transfers between accounts, nor for splits. The person's rules in Actual are not applied: give the category if it is known.",
  input,
  output,
  destructive: false,
  // The request key makes a repeat find the first.
  idempotent: true,
  run: async (asked, { budget, today }) => {
    checkOnePayee(asked);
    checkDay(asked.date, today());
    return budget.edit(async (open) => {
      const accounts = await open.accounts();
      const groups = await open.categoryGroups();
      const payees = await open.payees();
      const format = await open.format();
      const categories = groups.flatMap((group) => group.categories);
      const account = pick(accounts, asked.account, "account");
      const payee = payeeAsked(asked, payees) ?? null;
      const wanted: NewTransaction = {
        id: idOfRequest(asked.requestKey),
        accountId: account.id,
        date: asked.date,
        amount: centsOf(asked.amount, asked.direction, format),
        payee,
        categoryId:
          asked.category === undefined
            ? null
            : pick(categories, asked.category, "category").id,
        notes: asked.notes ?? null,
        cleared: asked.cleared,
      };
      if (!asked.allowDuplicate) {
        const { date } = asked;
        checkDuplicate(
          wanted,
          await open.transactions({
            start: date,
            end: date,
            accountId: account.id,
            // A split is one payment: its whole counts, not each part.
            whole: true,
          }),
        );
      }
      const { transaction, changed } = await open.createTransaction(wanted);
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
        created: changed,
        transaction: describe(transaction),
      };
    });
  },
});
