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
import {
  MAX_ADDED,
  MAX_ADDED_REASON,
} from "../actual/change-kinds/create-transactions.js";
import { addDays } from "../actual/days.js";
import type {
  BudgetFormat,
  Category,
  NewTransaction,
  Payee,
  Transaction,
} from "../actual/index.js";
import { type AtFault, byReason, MAX_PLACES } from "../actual/places.js";
import { defineChange, ON_YES } from "./define-change.js";
import { currencyOf, currencySchema, signedCents } from "./money.js";
import { namedInput, pick } from "./named.js";
import { idFor, requestKeyInput } from "./request-key.js";
import {
  applyRulesInput,
  rulesApplied,
  rulesAppliedOutput,
} from "./rules-applied.js";
import { schedulePaid, schedulePaidOutput } from "./schedule-paid.js";
import {
  type LikelyThere,
  likelyThere,
  MATCH_DAYS,
} from "./statement-match.js";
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
    .max(MAX_ADDED)
    .describe(
      `1 to ${MAX_ADDED} transactions, in the statement's order: each line that get_statement_comparison says is missing, and that the person said yes to.`,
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

/** How long a refusal may be: the adapter's, which names as many. */
const MAX_REASON = MAX_ADDED_REASON;

/**
 * What `make` gives for each item, or one refusal that names every item it
 * refused, grouped by why (src/actual/places.ts). One code for all, or
 * `invalid-request`.
 */
function eachItem<T, R>(
  items: readonly T[],
  make: (item: T, place: number) => R,
): R[] {
  const made: R[] = [];
  const atFault: (AtFault & { readonly code: string })[] = [];
  for (const [place, item] of items.entries()) {
    try {
      made.push(make(item, place));
    } catch (thrown) {
      if (!(thrown instanceof ToolFailure)) throw thrown;
      atFault.push({ index: place, why: thrown.message, code: thrown.code });
    }
  }
  const [first] = atFault;
  if (first === undefined) return made;
  const same = atFault.every(({ code }) => code === first.code);
  const lead = "Nothing was added.";
  throw new ToolFailure(
    same ? first.code : "invalid-request",
    `${lead} ${byReason("transactions", atFault, MAX_REASON - lead.length - 1)}`,
  );
}

/** The items that may be there already, each with what it may be. */
function duplicatesOf(found: readonly LikelyThere[]): string {
  const which = found
    .slice(0, MAX_PLACES)
    .map((one) =>
      "transactionId" in one
        ? `transactions[${one.item}] (id ${one.transactionId})`
        : `transactions[${one.item}] (the day and amount of transactions[${one.earlierItem}])`,
    );
  const more = found.length - MAX_PLACES;
  return `${which.join(", ")}${more > 0 ? ` and ${more} more` : ""}`;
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
  throw new ToolFailure(
    "possible-duplicate",
    `Nothing was added. These may be in the account already: ${duplicatesOf(found)}. Show them to the person; only for one they say is another, repeat with its \`allowDuplicate\`.`,
  );
}

interface Budget {
  readonly categories: readonly Category[];
  readonly payees: readonly Payee[];
  readonly format: BudgetFormat;
  /** Today, read once for the whole list. */
  readonly day: string;
}

/** The cents of an item; 0 is refused, as no bank line has it. */
function centsOf(amount: string, format: BudgetFormat): number {
  const cents = signedCents(amount, format);
  if (cents === 0) {
    throw new ToolFailure("invalid-request", "The amount can't be 0.");
  }
  return cents;
}

/**
 * The transactions asked for, their names found, all cleared. Each item is
 * checked in one pass, so that one refusal names every item at fault.
 */
function wantedOf(
  asked: z.output<typeof input>,
  accountId: string,
  { categories, payees, format, day }: Budget,
): NewTransaction[] {
  return eachItem(asked.transactions, (item, place) => {
    checkOnePayee(item);
    checkDay(item.date, day);
    return {
      id: idOfItem(asked.requestKey, place),
      accountId,
      date: item.date,
      amount: centsOf(item.amount, format),
      payee: payeeAsked(item, payees) ?? null,
      categoryId:
        item.category === undefined
          ? null
          : pick(categories, item.category, "category").id,
      notes: item.notes ?? null,
      // What a statement has, the bank has: decided by the maintainer.
      cleared: true,
      ...(asked.applyRules ? { fillFromRules: true as const } : {}),
    };
  });
}

export const createStatementTransactions = defineChange({
  name: "create_statement_transactions",
  title: "Add a statement's missing transactions",
  description: `Adds to one account what a bank statement has and Actual doesn't, 1 to ${MAX_ADDED} transactions in one call, all or none, each marked cleared, and answers with each as saved. Use it after get_statement_comparison, with the lines it says are missing. ${ON_YES} For a payment divided among categories use create_transaction, and for money between the person's accounts create_transfer, each with \`cleared: true\`. One that pays a schedule is linked to it; if it was paid early, the schedule may still expect that day: then offer to skip it with update_schedule_next_date. The person's rules in Actual fill in the category and the notes when left out: tell the person what they filled in.`,
  input,
  output,
  destructive: false,
  // The request key makes a repeat find the first.
  idempotent: true,
  repeat: { by: "request-key", key: ({ requestKey }) => requestKey },
  run: async (asked, { budget, today }) => {
    const day = today();
    return budget.edit(async (open) => {
      const accounts = await open.accounts();
      const groups = await open.categoryGroups();
      const payees = await open.payees();
      const format = await open.format();
      const categories = groups.flatMap((group) => group.categories);
      const account = pick(accounts, asked.account, "account");
      const wanted = wantedOf(asked, account.id, {
        categories,
        payees,
        format,
        day,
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
