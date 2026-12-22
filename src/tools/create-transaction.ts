// create_transaction: adds one plain transaction to one account. The
// checks that need no clock and no currency are the adapter's, made on
// the copy the change is made in (src/actual/write-rules.ts); here are
// what an argument means and what looks like a mistake.
//
// - The amount is text in the currency's own units, not cents as the
//   answers have it: 1000 meant as ¥1,000 would be ¥10 as cents, and
//   nothing could tell.
// - The day is near today: Actual's budget starts three months before the
//   first transaction (`getBudgetRange`, @actual-app/api 26.12.0), so a
//   mistyped year adds that many empty months.
// - A transaction with the same account, day, amount and payee is more
//   often the same one than another: refused until the call says so.

import { createHash } from "node:crypto";
import * as z from "zod";
import { addDays } from "../actual/days.js";
import type {
  BudgetFormat,
  NewTransaction,
  Transaction,
} from "../actual/index.js";
import { defineChange } from "./define-change.js";
import { currencyOf, currencySchema } from "./money.js";
import { namedInput, pick } from "./named.js";
import { daySchema } from "./periods.js";
import { describer, transactionSchema } from "./transaction-row.js";
import { ToolFailure } from "./types.js";

const DAYS_BACK = 3653;
const DAYS_AHEAD = 366;

const input = z.strictObject({
  account: namedInput("account"),
  date: daySchema.describe(
    "The day, YYYY-MM-DD: at most ten years ago, and one year ahead.",
  ),
  amount: z
    .string()
    .regex(
      /^\d{1,10}(\.\d{1,2})?$/,
      'Write the amount as digits, with a point before any decimals: "12.50".',
    )
    .describe(
      'In the budget\'s currency, as text, without sign, symbol or thousands separator: "12.50", or "1000" for ¥1,000. Not in cents.',
    ),
  direction: z
    .enum(["in", "out"])
    .describe("`out` for money spent, `in` for money received."),
  payee: namedInput("payee")
    .optional()
    .describe(
      "An existing payee's id or exact name (list_payees). Not one that stands for an account: transfers can't be made here.",
    ),
  newPayee: z
    .string()
    .min(1)
    .optional()
    .describe(
      "Instead of `payee`: the name of a payee to make, when list_payees has none that fits.",
    ),
  category: namedInput("category")
    .optional()
    .describe(
      "The category's id or exact name (list_categories). Left out, the transaction is uncategorized; an off-budget account takes none.",
    ),
  notes: z.string().min(1).max(500).optional(),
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

/** The cents of an amount written in units, as `input` lets it through. */
export function centsOf(
  amount: string,
  direction: "in" | "out",
  format: BudgetFormat,
): number {
  const [units = "", decimals = ""] = amount.split(".");
  const cents = Number(units) * 100 + Number(decimals.padEnd(2, "0"));
  if (cents === 0) {
    throw new ToolFailure("invalid-request", "The amount can't be 0.");
  }
  if (format.currency.decimalPlaces === 0 && cents % 100 !== 0) {
    throw new ToolFailure(
      "invalid-request",
      "The budget's currency has no decimals.",
    );
  }
  return direction === "in" ? cents : -cents;
}

export function checkDay(date: string, today: string): void {
  if (date < addDays(today, -DAYS_BACK) || date > addDays(today, DAYS_AHEAD)) {
    throw new ToolFailure(
      "invalid-request",
      "That day is more than ten years ago or one year ahead: check the year.",
    );
  }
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
    if (asked.payee !== undefined && asked.newPayee !== undefined) {
      throw new ToolFailure(
        "invalid-request",
        "Give `payee` or `newPayee`, not both.",
      );
    }
    checkDay(asked.date, today());
    return budget.edit(async (open) => {
      const accounts = await open.accounts();
      const groups = await open.categoryGroups();
      const payees = await open.payees();
      const format = await open.format();
      const categories = groups.flatMap((group) => group.categories);
      const account = pick(accounts, asked.account, "account");
      const newName = asked.newPayee?.trim();
      const wanted: NewTransaction = {
        id: idOfRequest(asked.requestKey),
        accountId: account.id,
        date: asked.date,
        amount: centsOf(asked.amount, asked.direction, format),
        payee:
          newName !== undefined
            ? { newName }
            : asked.payee === undefined
              ? null
              : { id: pick(payees, asked.payee, "payee").id },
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
      const made =
        changed && newName !== undefined && transaction.payeeId !== null
          ? [
              {
                id: transaction.payeeId,
                name: newName,
                transferAccountId: null,
              },
            ]
          : [];
      const describe = describer({
        accounts,
        groups,
        payees: [...payees, ...made],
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
