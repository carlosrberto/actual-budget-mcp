// What the tools that write a transaction's fields take, and what those
// arguments mean: the amount, the day and the payee.
//
// - The amount is text in the currency's own units, not cents as the
//   answers have it: 1000 meant as ¥1,000 would be ¥10 as cents, and
//   nothing could tell.
// - The day is near today: Actual's budget starts three months before the
//   first transaction (`getBudgetRange`, @actual-app/api 26.12.0), so a
//   mistyped year adds that many empty months.

import * as z from "zod";
import { addDays } from "../actual/days.js";
import type { BudgetFormat, NewTransaction, Payee } from "../actual/index.js";
import { signedInput, unsignedCents } from "./money.js";
import { namedInput, pick } from "./named.js";
import { daySchema } from "./periods.js";
import { ToolFailure } from "./types.js";

const DAYS_BACK = 3653;
const DAYS_AHEAD = 366;

export const dayInput = daySchema.describe(
  "The day, YYYY-MM-DD: at most ten years ago, and one year ahead.",
);

export const amountInput = z
  .string()
  .regex(
    /^\d{1,10}(\.\d{1,2})?$/,
    'Write the amount as digits, with a point before any decimals: "12.50".',
  )
  .describe(
    'In the budget\'s currency, as text, without sign, symbol or thousands separator: "12.50", or "1000" for ¥1,000. Not in cents.',
  );

/**
 * A signed amount as a bank statement has it: the comparison and the tool
 * that adds what it found missing take the same, so a line is copied from
 * one to the other, not converted.
 */
export const statementAmountInput = signedInput(
  'Write the amount as digits, with a minus for money out and no sign for money in, and a point before any decimals: "-12.50", "12.50".',
).describe(
  'In the budget\'s currency, as text, without symbol or thousands separator: "-12.50" for money out of the account, "12.50" for money in, without a plus. Not in cents. On a card\'s statement that prints purchases without a sign, a purchase is negative too.',
);

export const directionInput = z
  .enum(["in", "out"])
  .describe("`out` for money spent, `in` for money received.");

export const payeeInput = namedInput("payee").describe(
  "An existing payee's id or exact name (list_payees). Not one that stands for an account: money moved between accounts is a transfer.",
);

export const newPayeeInput = z
  .string()
  .min(1)
  .describe(
    "Instead of `payee`: the name of a payee to make, when list_payees has none that fits.",
  );

export const notesInput = z.string().min(1).max(500);

export const allowDuplicateInput = z
  .boolean()
  .default(false)
  .describe(
    "Only after `possible-duplicate`, when the person says it is another one.",
  );

/** The cents of an amount written in units, as `amountInput` lets it through. */
export function centsOf(
  amount: string,
  direction: "in" | "out",
  format: BudgetFormat,
): number {
  const cents = unsignedCents(amount, format);
  if (cents === 0) {
    throw new ToolFailure("invalid-request", "The amount can't be 0.");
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

/** The two ways to say a payee: one there is (null for none), or one to make. */
export interface PayeeAsked {
  readonly payee?: string | null | undefined;
  readonly newPayee?: string | undefined;
}

/** Refuses both at once. It needs no budget, so it is checked before one is opened. */
export function checkOnePayee({ payee, newPayee }: PayeeAsked): void {
  if (payee !== undefined && newPayee !== undefined) {
    throw new ToolFailure(
      "invalid-request",
      "Give `payee` or `newPayee`, not both.",
    );
  }
}

/** The payee asked for; undefined when nothing was said of it. */
export function payeeAsked(
  { payee, newPayee }: PayeeAsked,
  payees: readonly Payee[],
): NewTransaction["payee"] | undefined {
  if (newPayee !== undefined) return { newName: newPayee.trim() };
  if (payee === undefined || payee === null) return payee;
  return { id: pick(payees, payee, "payee").id };
}

/**
 * The budget's payees with the one a change made, so that its answer can
 * name it: nothing is read after the change.
 */
export function withMade(
  payees: readonly Payee[],
  asked: NewTransaction["payee"] | undefined,
  payeeId: string | null,
): readonly Payee[] {
  if (asked === undefined || asked === null || !("newName" in asked)) {
    return payees;
  }
  if (payeeId === null || payees.some(({ id }) => id === payeeId)) {
    return payees;
  }
  return [
    ...payees,
    { id: payeeId, name: asked.newName, transferAccountId: null },
  ];
}
