// create_statement_transactions: adds to one account the transactions that a
// bank statement has and Actual doesn't, all of them or none, each cleared
// (decision 0039). What each must be to be stored is checked by the adapter,
// on the copy the change is made in (src/actual/change-kinds/
// create-transactions.ts); here is what looks like a mistake.
//
// - An item is refused as a possible duplicate when the account has a
//   transaction that the comparison would match it with, or an earlier item
//   has its day and amount (statement-match.ts): wider than
//   create_transaction's check, as a line is about a week loose, and its
//   payee is the client's reading of a bank's text.

import * as z from "zod";
import { addDays } from "../actual/days.js";
import type {
  Category,
  NewTransaction,
  Payee,
  Transaction,
} from "../actual/index.js";
import { defineChange } from "./define-change.js";
import { currencyOf, currencySchema, signedCents } from "./money.js";
import { namedInput, pick } from "./named.js";
import { idFor, requestKeyInput } from "./request-key.js";
import {
  applyRulesInput,
  rulesApplied,
  rulesAppliedOutput,
} from "./rules-applied.js";
import { schedulePaid, schedulePaidOutput } from "./schedule-paid.js";
import { likelyThere, MATCH_DAYS } from "./statement-match.js";
import {
  checkDay,
  checkOnePayee,
  dayInput,
  newPayeeInput,
  notesInput,
  payeeAsked,
  payeeInput,
  statementAmountInput,
  withMade,
} from "./transaction-input.js";
import { describer, transactionSchema } from "./transaction-row.js";
import { ToolFailure } from "./types.js";

/** As many as one comparison takes. */
const MAX_ITEMS = 100;

const itemInput = z.strictObject({
  date: dayInput,
  amount: statementAmountInput,
  payee: payeeInput.optional(),
  newPayee: newPayeeInput.optional(),
  category: namedInput("category")
    .optional()
    .describe(
      "The category's id or exact name (list_categories). Left out, the person's rules may fill it in, else it is uncategorized; an off-budget account takes none.",
    ),
  notes: notesInput.optional(),
  allowDuplicate: z
    .boolean()
    .default(false)
    .describe(
      "Only after `possible-duplicate`, for this item alone, when the person says it is another one.",
    ),
});

const input = z.strictObject({
  account: namedInput("account"),
  transactions: z
    .array(itemInput)
    .min(1)
    .max(MAX_ITEMS)
    .describe(
      `1 to ${MAX_ITEMS} transactions, in the statement's order: each line that get_statement_comparison says is missing, and that the person said yes to.`,
    ),
  applyRules: applyRulesInput,
  requestKey: requestKeyInput.describe(
    "A new unique text for this list, such as a UUID: one for the whole call. Repeating the same call with the same key never adds them twice; the same key with a list given otherwise is refused. A category or notes left out aren't compared, whatever `applyRules` says.",
  ),
});

const output = z.strictObject({
  currency: currencySchema,
  created: z
    .boolean()
    .describe(
      "False when this request key had added them all already: nothing was added now.",
    ),
  createdCount: z.int(),
  transactions: z
    .array(
      z.strictObject({
        transaction: transactionSchema.describe("As it is in Actual now."),
        ...schedulePaidOutput,
        ...rulesAppliedOutput,
      }),
    )
    .describe("In the order asked."),
});

/** The id of the transaction at `place` in a request's list. */
export function idOfItem(requestKey: string, place: number): string {
  // The place is in it and the length isn't: with the length, a list one
  // shorter would have new ids, and be added a second time.
  return idFor(`create_statement_transactions ${place}`, requestKey);
}

type Item = z.output<typeof itemInput>;

/** A failure of one item, said with its place. */
function atItem<T>(place: number, make: () => T): T {
  try {
    return make();
  } catch (thrown) {
    if (!(thrown instanceof ToolFailure)) throw thrown;
    throw new ToolFailure(
      thrown.code,
      `transactions[${place}]: ${thrown.message} Nothing was added.`,
    );
  }
}

/** Refuses the items that may be there already, each named. */
export function checkDuplicates(
  wanted: readonly NewTransaction[],
  items: readonly Pick<Item, "allowDuplicate">[],
  rows: readonly Transaction[],
): void {
  // A repeat: the adapter answers it with the first ones, or refuses it.
  const ids = new Set(wanted.map(({ id }) => id));
  if (rows.some(({ id }) => ids.has(id))) return;
  const found = likelyThere(
    wanted.map(({ date, amount }, index) => ({
      date,
      amount,
      allowDuplicate: items[index]?.allowDuplicate ?? false,
    })),
    rows,
  );
  if (found.length === 0) return;
  const which = found.map((one) =>
    "transactionId" in one
      ? `item ${one.item} (id ${one.transactionId})`
      : `item ${one.item} (as item ${one.earlierItem})`,
  );
  throw new ToolFailure(
    "possible-duplicate",
    `Nothing was added. These may be in the account already: ${which.join(", ")}. Show them to the person; only for one they say is another, repeat with its \`allowDuplicate\`.`,
  );
}

interface Budget {
  readonly categories: readonly Category[];
  readonly payees: readonly Payee[];
}

/** The transactions asked for, their names found, all cleared. */
function wantedOf(
  asked: z.output<typeof input>,
  accountId: string,
  amounts: readonly number[],
  { categories, payees }: Budget,
): NewTransaction[] {
  return asked.transactions.map((item, place) =>
    atItem(place, () => ({
      id: idOfItem(asked.requestKey, place),
      accountId,
      date: item.date,
      amount: amounts[place] ?? 0,
      payee: payeeAsked(item, payees) ?? null,
      categoryId:
        item.category === undefined
          ? null
          : pick(categories, item.category, "category").id,
      notes: item.notes ?? null,
      // What a statement has, the bank has: decided by the maintainer.
      cleared: true,
      ...(asked.applyRules ? { fillFromRules: true as const } : {}),
    })),
  );
}

export const createStatementTransactions = defineChange({
  name: "create_statement_transactions",
  title: "Add a statement's missing transactions",
  description: `Adds to one account of the person's budget the transactions that a bank statement has and Actual doesn't, 1 to ${MAX_ITEMS} in one call, all or none, each marked cleared, and answers with each as saved. Only when the person asks for it: after get_statement_comparison, with the lines it says are missing, once the person has seen them and said yes. For a payment divided among categories use create_transaction, and for money moved between accounts create_transfer, each with \`cleared: true\`. The person's rules in Actual fill in the category and the notes when left out: tell the person what they filled in.`,
  input,
  output,
  destructive: false,
  // The request key makes a repeat find the first.
  idempotent: true,
  repeat: { by: "request-key", key: ({ requestKey }) => requestKey },
  run: async (asked, { budget, today }) => {
    for (const [place, item] of asked.transactions.entries()) {
      atItem(place, () => {
        checkOnePayee(item);
        checkDay(item.date, today());
      });
    }
    return budget.edit(async (open) => {
      const accounts = await open.accounts();
      const groups = await open.categoryGroups();
      const payees = await open.payees();
      const format = await open.format();
      const categories = groups.flatMap((group) => group.categories);
      const account = pick(accounts, asked.account, "account");
      const amounts = asked.transactions.map(({ amount }, place) =>
        atItem(place, () => {
          const cents = signedCents(amount, format);
          if (cents === 0) {
            throw new ToolFailure("invalid-request", "The amount can't be 0.");
          }
          return cents;
        }),
      );
      const wanted = wantedOf(asked, account.id, amounts, {
        categories,
        payees,
      });
      if (asked.transactions.some(({ allowDuplicate }) => !allowDuplicate)) {
        const days = wanted.map(({ date }) => date).sort();
        checkDuplicates(
          wanted,
          asked.transactions,
          await open.transactions({
            accountId: account.id,
            start: addDays(days[0] ?? "", -MATCH_DAYS),
            end: addDays(days.at(-1) ?? "", MATCH_DAYS),
            // A split is one payment: its whole counts, not each part.
            whole: true,
          }),
        );
      }
      const made = await open.createTransactions({ transactions: wanted });
      // Nothing is read after the change: a failure then would look like
      // one of the change.
      const withPayees = made.transactions.reduce(
        (known, { transaction }, place) =>
          withMade(known, wanted[place]?.payee, transaction.payeeId),
        payees,
      );
      const describe = describer({
        accounts,
        groups,
        payees: withPayees,
        format,
      });
      return {
        currency: currencyOf(format),
        created: made.changed,
        createdCount: made.changed ? made.transactions.length : 0,
        transactions: made.transactions.map((one) => ({
          transaction: describe(one.transaction),
          ...schedulePaid(one),
          ...rulesApplied(one.rules),
        })),
      };
    });
  },
});
