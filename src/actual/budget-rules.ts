// What setting and moving budgeted amounts must be, as plain checks over a
// month of the budget (decision 0038). As those of cleared-rules.ts, they
// run in the worker, on the copy the change is made in: everything is
// checked before anything is written, and one refused refuses it all.
//
// Read in Actual 26.12.0 (loot-core's src/server/budget/actions.ts and
// src/server/api.ts, in @actual-app/api's dist/index.js):
// - `setBudget` stores any whole number for any category and month: an
//   income category of an envelope budget gets a row that nothing shows,
//   and a month past the budget's last one adds the months in between;
// - `transferCategory` has no limit, and with the same category on both
//   sides its second write replaces the first, which adds the amount to it.
//
// A refusal says which category by its place in the call, never by its name:
// a name is the budget's text, and a model would read it as the server's.

import { ActualError, type ActualErrorCode } from "./errors.js";
import { formatAmount } from "./format.js";
import type {
  BudgetedAmount,
  BudgetedChange,
  BudgetedMove,
  BudgetFormat,
  BudgetMonth,
  BudgetMonthCategory,
} from "./types.js";
import { checkAmount, invalid, MAX_CENTS } from "./write-rules.js";

/** The most categories one call sets. */
export const MAX_BUDGETED = 100;

/** The most categories a refusal says something of, so that it stays short. */
const MAX_REFUSED = 10;

/** The longest reason the checks here give. */
export const MAX_BUDGETED_REASON = 1500;

/** A category of a month; hidden when its group is, too. */
export function categoryIn(
  month: BudgetMonth,
  id: string,
): BudgetMonthCategory | undefined {
  for (const group of month.groups) {
    const found = group.categories.find((category) => category.id === id);
    if (found !== undefined) {
      return { ...found, hidden: found.hidden || group.hidden };
    }
  }
  return undefined;
}

/** An amount as a refusal says it: exact, also where the format rounds it. */
const say = (cents: number, format: BudgetFormat) =>
  `${formatAmount(cents, format)} (${cents} cents)`;

const READ_AGAIN = "Read the month again, and ask the person.";

interface Refusal {
  readonly code: ActualErrorCode;
  readonly why: string;
}

function refusalOf(
  { categoryId, current, amount }: BudgetedChange["categories"][number],
  month: BudgetMonth,
  format: BudgetFormat,
): Refusal | null {
  const category = categoryIn(month, categoryId);
  if (category === undefined) {
    return { code: "not-found", why: "is no category of the budget" };
  }
  const { budgeted } = category;
  if (budgeted === null) {
    return {
      code: "invalid-request",
      why: "is income, which has no budgeted amount in this budget: money received goes to To Budget",
    };
  }
  // So already, as after a first call whose answer was lost.
  if (budgeted === amount || budgeted === current) return null;
  return {
    code: "changed-since",
    why: `has ${say(budgeted, format)} budgeted now, not ${say(current, format)}`,
  };
}

/**
 * The amounts to write: those of the categories that don't have theirs
 * already, so none for a repeat. Throws unless every one can be set.
 */
export function checkAmounts(
  { categories }: BudgetedChange,
  month: BudgetMonth,
  format: BudgetFormat,
): BudgetedAmount[] {
  if (categories.length === 0 || categories.length > MAX_BUDGETED) {
    throw invalid(`Give 1 to ${MAX_BUDGETED} categories.`);
  }
  const seen = new Set<string>();
  const refused: { place: string; refusal: Refusal }[] = [];
  for (const [index, asked] of categories.entries()) {
    const place = `categories[${index}]`;
    if (seen.has(asked.categoryId)) {
      throw invalid(
        `${place} is there twice: give each category once. Nothing was changed.`,
      );
    }
    seen.add(asked.categoryId);
    if (
      !Number.isSafeInteger(asked.amount) ||
      Math.abs(asked.amount) > MAX_CENTS
    ) {
      throw invalid("An amount must be a whole number of cents.");
    }
    const refusal = refusalOf(asked, month, format);
    if (refusal !== null) refused.push({ place, refusal });
  }
  const [first] = refused;
  if (first === undefined) {
    return categories
      .filter(
        ({ categoryId, amount }) =>
          categoryIn(month, categoryId)?.budgeted !== amount,
      )
      .map(({ categoryId, amount }) => ({ categoryId, amount }));
  }
  const codes = new Set(refused.map(({ refusal }) => refusal.code));
  const more = refused.length - MAX_REFUSED;
  const said = [
    "None of them was changed.",
    ...refused
      .slice(0, MAX_REFUSED)
      .map(({ place, refusal }) => `${place} ${refusal.why}.`),
    ...(more > 0 ? [`And ${more} more can't be set.`] : []),
    ...(codes.has("changed-since") ? [READ_AGAIN] : []),
  ];
  throw new ActualError(
    codes.size === 1 ? first.refusal.code : "invalid-request",
    { reason: said.join(" ") },
  );
}

/**
 * Throws unless every category has the amount the call says it has, or every
 * one has its new amount: amounts worked out from each other are saved
 * together, so anything else is another state than both. `checkAmounts` would
 * take some of each, and set the rest: right for amounts that a call says,
 * which a repeat says again, but not for ones worked out anew each time
 * (decision 0046).
 */
export function checkTogether(
  categories: BudgetedChange["categories"],
  month: BudgetMonth,
  format: BudgetFormat,
): void {
  if (haveAmounts(month, categories)) return;
  const refused = categories.flatMap(({ categoryId, current }, index) => {
    const now = categoryIn(month, categoryId)?.budgeted ?? 0;
    return now === current
      ? []
      : [
          `categories[${index}] has ${say(now, format)} budgeted now, not ${say(current, format)}.`,
        ];
  });
  if (refused.length === 0) return;
  const more = refused.length - MAX_REFUSED;
  throw new ActualError("changed-since", {
    reason: [
      "None of them was changed.",
      ...refused.slice(0, MAX_REFUSED),
      ...(more > 0 ? [`And ${more} more have another amount.`] : []),
      `An earlier, equal call may have been saved. ${READ_AGAIN}`,
    ].join(" "),
  });
}

/** What both sides of a move have once it is made. */
export function amountsMoved(move: BudgetedMove): readonly BudgetedAmount[] {
  return [
    { categoryId: move.fromId, amount: move.fromBudgeted - move.amount },
    { categoryId: move.toId, amount: move.toBudgeted + move.amount },
  ];
}

/** Whether each of those has that amount budgeted in the month. */
export function haveAmounts(
  month: BudgetMonth,
  amounts: readonly BudgetedAmount[],
): boolean {
  return amounts.every(
    ({ categoryId, amount }) =>
      categoryIn(month, categoryId)?.budgeted === amount,
  );
}

/**
 * Whether to move, or `done`: both sides are as the move leaves them, as
 * after a first call whose answer was lost. Throws when neither. The amount
 * is more than 0, so the two can't both be true.
 */
export function checkMove(
  move: BudgetedMove,
  month: BudgetMonth,
  format: BudgetFormat,
): "move" | "done" {
  const { fromId, toId, amount, fromBudgeted, toBudgeted } = move;
  if (fromId === toId) {
    throw invalid("Give two different categories. Nothing was changed.");
  }
  checkAmount(amount);
  if (amount < 0) throw invalid("The amount to move must be more than 0.");
  const budgetedOf = (place: string, id: string): number => {
    const category = categoryIn(month, id);
    if (category === undefined) {
      throw new ActualError("not-found", {
        reason: `${place} is no category of the budget.`,
      });
    }
    if (category.income || category.budgeted === null) {
      throw invalid(
        `${place} is income: an amount is moved between spending categories only. Nothing was changed.`,
      );
    }
    return category.budgeted;
  };
  const from = budgetedOf("`from`", fromId);
  const to = budgetedOf("`to`", toId);
  const moved = amountsMoved(move);
  if (from === fromBudgeted && to === toBudgeted) {
    // A later call couldn't say it, so couldn't change it back.
    if (moved.some((side) => Math.abs(side.amount) >= MAX_CENTS)) {
      throw invalid(
        "One of the two would have ten billion or more budgeted. Nothing was changed.",
      );
    }
    return "move";
  }
  if (haveAmounts(month, moved)) return "done";
  const side = (place: string, now: number, said: number) =>
    `${place} has ${say(now, format)} budgeted now, and the call says ${say(said, format)}.`;
  throw new ActualError("changed-since", {
    reason: `${side("`from`", from, fromBudgeted)} ${side("`to`", to, toBudgeted)} ${READ_AGAIN}`,
  });
}
