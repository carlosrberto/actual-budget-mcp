// create_transaction: adds one transaction to one account, a split included. The
// checks that need no clock and no currency are the adapter's, made on
// the copy the change is made in (src/actual/write-rules.ts); here are
// what looks like a mistake; what an argument means is transaction-input.ts.
//
// - A transaction with the same account, day, amount and payee is more
//   often the same one than another: refused until the call says so.

import * as z from "zod";
import type {
  BudgetFormat,
  Category,
  NewPart,
  NewTransaction,
  Transaction,
} from "../actual/index.js";
import { defineChange, ON_YES } from "./define-change.js";
import { currencyOf, currencySchema } from "./money.js";
import { namedInput, pick } from "./named.js";
import { idFor, requestKeyInput } from "./request-key.js";
import {
  applyRulesInput,
  rulesApplied,
  rulesAppliedOutput,
} from "./rules-applied.js";
import { schedulePaid, schedulePaidOutput } from "./schedule-paid.js";
import {
  allowDuplicateInput,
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

const MAX_PARTS = 30;

const partInput = z.strictObject({
  amount: amountInput,
  category: namedInput("category"),
  notes: notesInput.optional(),
});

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
      "The category's id or exact name (list_categories). Left out, the person's rules may fill it in, else the transaction is uncategorized; an off-budget account takes none.",
    ),
  notes: notesInput.optional(),
  cleared: z
    .boolean()
    .default(false)
    .describe("Whether the bank has it already."),
  splits: z
    .array(partInput)
    .min(2)
    .max(MAX_PARTS)
    .optional()
    .describe(
      "Only for one payment divided among categories, instead of `category`: its parts. Their amounts must add up to `amount` exactly.",
    ),
  applyRules: applyRulesInput,
  requestKey: requestKeyInput.describe(
    "A new unique text for each one to add, such as a UUID. Repeating the same call with the same key never adds a second one; the same key with anything given different is refused. A category or notes left out aren't compared, whatever `applyRules` says: the first one is answered as it is.",
  ),
  allowDuplicate: allowDuplicateInput,
});

const output = z.strictObject({
  currency: currencySchema,
  created: z
    .boolean()
    .describe(
      "False when this request key had added it already: nothing was added now.",
    ),
  transaction: transactionSchema.describe(
    "As it is in Actual now. Of a split, the whole.",
  ),
  ...schedulePaidOutput,
  ...rulesAppliedOutput,
  parts: z
    .array(transactionSchema)
    .optional()
    .describe("Only of a split: its parts, as search_transactions lists them."),
});

/** The id a request's transaction has: the same for the same key. */
export function idOfRequest(requestKey: string): string {
  return idFor("create_transaction", requestKey);
}

/** The parts asked for: each goes the way the whole does. */
function partsOf(
  asked: Pick<z.output<typeof input>, "splits" | "direction" | "requestKey">,
  categories: readonly Category[],
  format: BudgetFormat,
): readonly NewPart[] | undefined {
  return asked.splits?.map((part, index) => ({
    id: idFor(`create_transaction part ${index}`, asked.requestKey),
    amount: centsOf(part.amount, asked.direction, format),
    categoryId: pick(categories, part.category, "category").id,
    notes: part.notes ?? null,
  }));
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
  description: `Adds one transaction to one account, and answers with it as saved. ${ON_YES} For one payment divided among categories, give \`splits\`. If it sounds like a bill or something that repeats (rent, power, a subscription), or the person says it is scheduled, look in list_schedules first: one that is there is paid with create_schedule_payment instead, or a schedule paid early may ask for it again. Not for money between the person's accounts: that is create_transfer. Unsure of the category? Leave it out: the person's rules in Actual may fill in the category and the notes, and nothing else. Tell the person what they filled in.`,
  input,
  output,
  destructive: false,
  // The request key makes a repeat find the first.
  idempotent: true,
  repeat: { by: "request-key", key: ({ requestKey }) => requestKey },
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
      const parts = partsOf(asked, categories, format);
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
        ...(parts === undefined ? {} : { parts }),
        ...(asked.applyRules ? { fillFromRules: true as const } : {}),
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
      const made = await open.createTransaction(wanted);
      const { transaction } = made;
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
        created: made.changed,
        transaction: describe(transaction),
        ...schedulePaid(made),
        ...rulesApplied(made.rules),
        ...(made.parts.length === 0 ? {} : { parts: made.parts.map(describe) }),
      };
    });
  },
});
