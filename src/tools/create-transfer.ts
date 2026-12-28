// create_transfer: moves money between two of the person's accounts. Both
// sides are made at once, linked as Actual links its own
// (src/actual/new-rows.ts, decision 0029).
//
// A side that came with a bank import has the bank's text as its payee,
// not the other account, so a likely duplicate is looked for on each
// account by its day and amount alone.

import * as z from "zod";
import type { NewTransfer, Transaction } from "../actual/index.js";
import { defineChange, ON_YES } from "./define-change.js";
import { currencyOf, currencySchema } from "./money.js";
import { namedInput, pick } from "./named.js";
import { idFor, requestKeyInput } from "./request-key.js";
import { schedulePaid, schedulePaidOutput } from "./schedule-paid.js";
import {
  allowDuplicateInput,
  amountInput,
  centsOf,
  checkDay,
  dayInput,
  notesInput,
} from "./transaction-input.js";
import { describer, transactionSchema } from "./transaction-row.js";
import { ToolFailure } from "./types.js";

const input = z.strictObject({
  from: namedInput("account").describe(
    "The account the money leaves: its id or exact name (list_accounts).",
  ),
  to: namedInput("account").describe(
    "The account the money enters: its id or exact name (list_accounts).",
  ),
  date: dayInput,
  amount: amountInput,
  category: namedInput("category")
    .optional()
    .describe(
      "Only between an on-budget account and an off-budget one: the category's id or exact name (list_categories). Any other transfer has none.",
    ),
  notes: notesInput.optional().describe("On both sides."),
  cleared: z
    .boolean()
    .default(false)
    .describe("Whether both banks have it already."),
  requestKey: requestKeyInput,
  allowDuplicate: allowDuplicateInput,
});

const output = z.strictObject({
  currency: currencySchema,
  created: z
    .boolean()
    .describe(
      "False when this request key had added it already: nothing was added now.",
    ),
  from: transactionSchema.describe(
    "The side the money left, as in Actual now.",
  ),
  to: transactionSchema.describe("The side it entered, as in Actual now."),
  ...schedulePaidOutput,
});

/** Refuses one that may be there already, on either account. */
export function checkTransferDuplicate(
  asked: NewTransfer,
  fromSameDay: readonly Transaction[],
  toSameDay: readonly Transaction[],
): void {
  // A repeat: the adapter answers it with the first one.
  if (fromSameDay.some((row) => row.id === asked.fromId)) return;
  const there =
    fromSameDay.find((row) => row.amount === -asked.amount) ??
    toSameDay.find((row) => row.amount === asked.amount);
  if (there !== undefined) {
    throw new ToolFailure(
      "possible-duplicate",
      `One of the two accounts already has a transaction with that day and amount, with the id ${there.id}: nothing was added. Find it with search_transactions on that day and show it to the person: it may be one side of this transfer, from a bank import, which Actual can turn into a transfer. Only if they say that this is another one, repeat with \`allowDuplicate\`.`,
    );
  }
}

export const createTransfer = defineChange({
  name: "create_transfer",
  title: "Add a transfer between accounts",
  description: `Adds a transfer between two of the person's accounts: both sides, linked, in one call, and answers with both as saved. It records it in Actual; nothing moves at the bank. ${ON_YES} It is neither spending nor income, unless it leaves the budget with a category. For one that a schedule expects, use create_schedule_payment; for budgeted money between categories, move_budgeted_amount.`,
  input,
  output,
  destructive: false,
  // The request key makes a repeat find the first.
  idempotent: true,
  repeat: { by: "request-key", key: ({ requestKey }) => requestKey },
  run: async (asked, { budget, today }) => {
    checkDay(asked.date, today());
    return budget.edit(async (open) => {
      const accounts = await open.accounts();
      const groups = await open.categoryGroups();
      const payees = await open.payees();
      const format = await open.format();
      const { date, requestKey } = asked;
      const wanted: NewTransfer = {
        fromId: idFor("create_transfer from", requestKey),
        toId: idFor("create_transfer to", requestKey),
        fromAccountId: pick(accounts, asked.from, "account").id,
        toAccountId: pick(accounts, asked.to, "account").id,
        date,
        amount: centsOf(asked.amount, "in", format),
        categoryId:
          asked.category === undefined
            ? null
            : pick(
                groups.flatMap((group) => group.categories),
                asked.category,
                "category",
              ).id,
        notes: asked.notes ?? null,
        cleared: asked.cleared,
      };
      if (!asked.allowDuplicate) {
        const sameDay = (accountId: string) =>
          open.transactions({ start: date, end: date, accountId, whole: true });
        checkTransferDuplicate(
          wanted,
          await sameDay(wanted.fromAccountId),
          await sameDay(wanted.toAccountId),
        );
      }
      const made = await open.createTransfer(wanted);
      // Nothing is read after the change: a failure then would look like
      // one of the change.
      const describe = describer({ accounts, groups, payees, format });
      return {
        currency: currencyOf(format),
        created: made.changed,
        from: describe(made.from),
        to: describe(made.to),
        ...schedulePaid(made),
      };
    });
  },
});
