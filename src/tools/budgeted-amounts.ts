// What update_budget_month_amounts and move_budgeted_amount share: how a
// call says an amount that is budgeted, what both answer, and the names in a
// refusal.

import * as z from "zod";
import { categoryIn } from "../actual/budget-rules.js";
import { ActualError } from "../actual/errors.js";
import type { Budgeted, BudgetFormat, Category } from "../actual/index.js";
import { budgetTotals, budgetTotalsSchema } from "./budget-totals.js";
import {
  currencyOf,
  currencySchema,
  money,
  moneySchema,
  signedInput,
} from "./money.js";
import { namedSchema } from "./named.js";
import { monthSchema } from "./periods.js";
import { ToolFailure } from "./types.js";

/** Always said: a change never falls back to the current month. */
export const budgetedMonthInput = monthSchema.describe(
  "The month, YYYY-MM: one that the budget has.",
);

/** What a category has budgeted, or is to have. */
export const budgetedInput = signedInput(
  'Write the amount as digits, with a point before any decimals, and a minus if it is negative: "400.00", "-20.00".',
);

/** How `budgetedInput` is written, for the end of a description. */
export const HOW_WRITTEN =
  'As text in the budget\'s currency, not in cents, without symbol or thousands separator: "400.00", "0", "-20.00".';

const beforeAndNow = z.strictObject({ before: moneySchema, now: moneySchema });

export const budgetedOutput = z.strictObject({
  currency: currencySchema,
  changed: z
    .boolean()
    .describe(
      "False when this call saved nothing, as it was so already: an earlier call that got no answer may have done it. Then each `before` is the same as `now`. A second, equal move needs the amounts as they are now.",
    ),
  month: z.string(),
  categories: z
    .array(
      z.strictObject({
        category: namedSchema,
        hidden: z
          .boolean()
          .describe("Hidden in Actual, itself or its group: tell the person."),
        changed: z.boolean(),
        budgeted: beforeAndNow,
        balance: beforeAndNow.describe(
          "What it has left, carried-over money included.",
        ),
        negative: z
          .boolean()
          .describe(
            "Whether it has less than nothing left now: tell the person. In an envelope budget, what is still overspent at the end of the month is taken from next month's To Budget, unless the category rolls its overspending over.",
          ),
      }),
    )
    .describe("In the order asked; of a move, `from` and then `to`."),
  toBudget: beforeAndNow
    .optional()
    .describe(
      "To Budget, only in an envelope budget. Negative is more budgeted than there is: tell the person.",
    ),
  totals: budgetTotalsSchema.describe("The month's, as they are now."),
});

/** The answer, from the month before and after. */
export function describeBudgeted(
  { changed, before, now }: Budgeted,
  categoryIds: readonly string[],
  format: BudgetFormat,
): z.input<typeof budgetedOutput> {
  const both = (was: number, is: number) => ({
    before: money(was, format),
    now: money(is, format),
  });
  return {
    currency: currencyOf(format),
    changed,
    month: now.month,
    categories: categoryIds.flatMap((id) => {
      const was = categoryIn(before, id);
      const is = categoryIn(now, id);
      // The adapter answers only with both months having them all.
      if (was === undefined || is === undefined) return [];
      const balance = is.balance ?? 0;
      return [
        {
          category: { id, name: is.name },
          hidden: is.hidden,
          changed: was.budgeted !== is.budgeted,
          budgeted: both(was.budgeted ?? 0, is.budgeted ?? 0),
          balance: both(was.balance ?? 0, balance),
          negative: balance < 0,
        },
      ];
    }),
    ...(before.type === "envelope" && now.type === "envelope"
      ? { toBudget: both(before.toBudget, now.toBudget) }
      : {}),
    totals: budgetTotals(now, format),
  };
}

const PLACE = /categories\[\d+\]|`(?:from|to)`/g;

/**
 * Makes the change, and has a refusal name the categories. The adapter says
 * only their places in the call, which `named` turns into what was named
 * there. The person's client alone is told: the log has the code.
 */
export async function namingRefused<T>(
  change: Promise<T>,
  named: Readonly<Record<string, Pick<Category, "name">>>,
): Promise<T> {
  try {
    return await change;
  } catch (thrown) {
    if (!(thrown instanceof ActualError) || thrown.reason === undefined) {
      throw thrown;
    }
    const message = thrown.message.replace(PLACE, (place) => {
      const category = Object.hasOwn(named, place) ? named[place] : undefined;
      return category === undefined ? place : `${category.name} (${place})`;
    });
    throw new ToolFailure(thrown.code, message);
  }
}
