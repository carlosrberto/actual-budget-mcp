// What adding, removing and applying a category's automations must be, as
// plain checks over what the budget has (decision 0046). They run in the
// worker, on the copy the change is made in.
//
// Read in Actual 26.12.0 (loot-core's src/server/budget/, in
// @actual-app/api's dist/index.js, and the app's validateAutomation.ts):
// - `storeTemplates` stores whatever list it is given, in place of the one
//   there is, and checks nothing;
// - the engine skips a schedule it has no name for, or none at all, with an
//   error for the whole category (`checkByAndSchedule`), and takes no income
//   category of an envelope budget (`acceptsTemplates`);
// - a tracking budget saves nothing up for a schedule: whatever `full` says, it
//   is budgeted whole in the month it is due (`runScheduleForecast`);
// - the app doesn't let one be saved for a schedule that is over.
//
// A refusal says which category by its place in the call, never by its name,
// as those of budget-rules.ts do.

import {
  AUTOMATION_UNITS,
  automationId,
  mayHoldAutomations,
  NEW_PRIORITY,
  type StoredAutomation,
  sharesPriority,
  storedFrom,
} from "./automation-terms.js";
import { MAX_BUDGETED, say } from "./budget-rules.js";
import { addMonths, isDay, isMonth, monthOf } from "./days.js";
import { ActualError } from "./errors.js";
import { isRecord } from "./plain-data.js";
import type {
  AutomationProblem,
  AutomationsRehearsed,
  AutomationTerms,
  BudgetedChange,
  BudgetFormat,
  CategoryAutomations,
  Schedule,
} from "./types.js";
import { invalid, MAX_CENTS } from "./write-rules.js";

/** The longest an automation's `every` and `everyMonths` are. */
export const MAX_EVERY = 1000;
export const MAX_EVERY_MONTHS = 600;
const YEARS_AWAY = 50;

/** The most refused categories an answer names, as in budget-rules.ts. */
const MAX_REFUSED = 10;

/** The longest reason `checkApplying` gives: a line for each it names. */
export const MAX_APPLYING_REASON = 2500;

/** A category's automations as stored, before anything is worked out. */
export interface StoredCategory {
  readonly categoryId: string;
  readonly income: boolean;
  /** Its automations are kept by Actual's form, and not in the notes. */
  readonly managed: boolean;
  /** Null when what is stored can't be read. */
  readonly stored: readonly StoredAutomation[] | null;
  readonly note: string;
}

/** The list in a category's `goal_def`; null when it isn't one. */
export function listFrom(goalDef: unknown): readonly StoredAutomation[] | null {
  if (goalDef === null || goalDef === undefined || goalDef === "") return [];
  if (typeof goalDef !== "string") return null;
  try {
    const list: unknown = JSON.parse(goalDef);
    return Array.isArray(list) &&
      list.every((item) => isRecord(item) && !Array.isArray(item))
      ? list
      : null;
  } catch {
    return null;
  }
}

/** The list that can be added to or taken from; throws when it can't be. */
export function editableList(
  category: StoredCategory | null,
): readonly StoredAutomation[] {
  if (category === null) {
    throw new ActualError("not-found", {
      reason: "No category has that id.",
    });
  }
  const { managed, note, stored } = category;
  if (!managed) {
    if (mayHoldAutomations(note)) {
      throw invalid(
        "That category's automations are lines in its notes (#template, #goal or #cleanup), which Actual would stop reading. The person moves them in Actual first: open the category's automations there and save. Nothing was changed.",
      );
    }
    // What is stored is only what Actual last read in the notes.
    return [];
  }
  if (stored === null) {
    throw invalid(
      "That category's automations can't be read, so nothing in them is changed here: the person does it in Actual.",
    );
  }
  return stored;
}

/** What the checks of a new automation look at. */
export interface AutomationGround {
  readonly income: boolean;
  readonly tracking: boolean;
  /** The one it covers; null if it covers none, or there is none. */
  readonly schedule: Schedule | null;
  readonly today: string;
}

function checkTerms(terms: AutomationTerms, today: string): void {
  if (terms.kind === "cover-schedule") return;
  const { amount } = terms;
  if (!Number.isSafeInteger(amount) || amount <= 0 || amount > MAX_CENTS) {
    throw invalid("The amount must be more than 0.");
  }
  const within = (value: number, max: number) =>
    Number.isInteger(value) && value >= 1 && value <= max;
  const now = monthOf(today);
  const latest = addMonths(now, YEARS_AWAY * 12);
  if (terms.kind === "fixed-amount") {
    const { every, unit, starting } = terms;
    if (!within(every, MAX_EVERY) || !AUTOMATION_UNITS.includes(unit)) {
      throw invalid(`\`every\` is 1 to ${MAX_EVERY}.`);
    }
    const earliest = addMonths(now, -YEARS_AWAY * 12);
    if (!isDay(starting) || starting < earliest || starting > latest) {
      throw invalid("`starting` must be a real day: check the year.");
    }
    return;
  }
  const { month, everyMonths } = terms;
  if (!isMonth(month) || month > latest) {
    throw invalid("`month` must be a real month: check the year.");
  }
  if (month < now) throw invalid("`month` has passed already.");
  if (everyMonths !== null && !within(everyMonths, MAX_EVERY_MONTHS)) {
    throw invalid(`\`repeatsEveryMonths\` is 1 to ${MAX_EVERY_MONTHS}.`);
  }
}

function checkSchedule({ schedule, income }: AutomationGround): Schedule {
  if (schedule === null) {
    throw new ActualError("not-found", {
      reason: "No schedule has that id.",
    });
  }
  if (schedule.name === null) {
    throw invalid(
      "That schedule has no name, and Actual can't cover one without: the person names it in Actual.",
    );
  }
  if (schedule.completed) throw invalid("That schedule is over.");
  const { amount } = schedule;
  if (amount === null) throw invalid("That schedule says no amount.");
  const goesIn = amount.from + amount.to > 0;
  if (goesIn !== income) {
    throw invalid(
      income
        ? "That schedule pays money out, and the category is income."
        : "That schedule brings money in: there is nothing to save for it.",
    );
  }
  return schedule;
}

/** The automation as it is to be stored, after those there are. */
export function newStored(
  terms: AutomationTerms,
  list: readonly StoredAutomation[],
  ground: AutomationGround,
): StoredAutomation {
  if (ground.income && !ground.tracking) {
    throw invalid(
      "Income has nothing to budget in this budget: money received goes to To Budget.",
    );
  }
  checkTerms(terms, ground.today);
  const schedule =
    terms.kind === "cover-schedule" ? checkSchedule(ground) : null;
  if (terms.kind === "cover-schedule" && ground.tracking && !terms.whenDue) {
    throw invalid(
      "In a tracking budget Actual saves nothing up for a schedule: it budgets it all in the month it is due. Tell the person, and give `whenDue` true if they want that.",
    );
  }
  const sibling =
    terms.kind === "fixed-amount" ? undefined : list.find(sharesPriority);
  const { priority } = sibling ?? {};
  return storedFrom(
    terms,
    typeof priority === "number" ? priority : NEW_PRIORITY,
    schedule?.name ?? null,
  );
}

export const idsOf = (list: readonly StoredAutomation[]) =>
  list.map(automationId);

const same = (one: readonly string[], other: readonly string[]) =>
  one.length === other.length && one.every((id, index) => id === other[index]);

const changedSince = () =>
  new ActualError("changed-since", {
    reason:
      "The category's automations aren't the ones the call says: read them again (list_budget_automations), and ask the person.",
  });

/**
 * The list with it added, or `done`: it is there after the others already, as
 * after a first call whose answer was lost. Throws when neither.
 */
export function checkAddition(
  list: readonly StoredAutomation[],
  current: readonly string[],
  added: StoredAutomation,
): readonly StoredAutomation[] | "done" {
  const now = idsOf(list);
  const id = automationId(added);
  if (same(now, [...current, id])) return "done";
  if (!same(now, current)) throw changedSince();
  if (now.includes(id)) {
    throw invalid(
      "The category has that very automation already: nothing was added.",
    );
  }
  return [...list, added];
}

/** The place of the one to remove, or `done`: as `checkAddition`. */
export function checkRemoval(
  list: readonly StoredAutomation[],
  current: readonly string[],
  id: string,
): number | "done" {
  // Of two alike either is the same to remove: the first.
  const place = current.indexOf(id);
  if (place === -1) {
    throw invalid("`automation` must be one of `currentAutomations`.");
  }
  const now = idsOf(list);
  if (same(now, current)) return place;
  if (same(now, current.toSpliced(place, 1))) return "done";
  throw changedSince();
}

const WHY: Readonly<Record<AutomationProblem, string>> = {
  income:
    "is income, which has no budgeted amount in this budget: money received goes to To Budget",
  unreadable:
    "has an automation that can't be read: the person opens it in Actual",
  "schedule-missing":
    "has an automation for a schedule that is gone, or has no name: the person puts it right in Actual, or it is deleted",
  "priorities-differ":
    "has automations that save by a date or cover a schedule with different priorities: the person gives them one in Actual",
  "income-in-notes":
    "is income with automations in its notes, which can't be worked out here: the person moves them to automations in Actual",
  "cannot-work-out": "has an automation that Actual can't work out",
};

/**
 * What each category's automations ask for, in the order asked. Throws unless
 * Actual can apply those of every one: it would apply none, or leave one out
 * without a word.
 */
export function checkApplying(
  categoryIds: readonly string[],
  found: readonly CategoryAutomations[],
): readonly number[] {
  if (categoryIds.length === 0 || categoryIds.length > MAX_BUDGETED) {
    throw invalid(`Give 1 to ${MAX_BUDGETED} categories.`);
  }
  const seen = new Set<string>();
  const refused: string[] = [];
  const asked: number[] = [];
  for (const [index, categoryId] of categoryIds.entries()) {
    const place = `categories[${index}]`;
    if (seen.has(categoryId)) {
      throw invalid(
        `${place} is there twice: give each category once. Nothing was changed.`,
      );
    }
    seen.add(categoryId);
    const one = found.find((item) => item.categoryId === categoryId);
    if (one === undefined) {
      throw new ActualError("not-found", {
        reason: `${place} is no category of the budget. Nothing was changed.`,
      });
    }
    const { automations, noteLines, problem, projected } = one;
    // Also for income: that it has none is what there is to say.
    if (automations.length + noteLines.length === 0 && problem === null) {
      refused.push(`${place} has no automations.`);
    } else if (problem !== null || projected === null) {
      refused.push(`${place} ${WHY[problem ?? "cannot-work-out"]}.`);
    } else asked.push(projected);
  }
  if (refused.length === 0) return asked;
  const more = refused.length - MAX_REFUSED;
  throw invalid(
    [
      "None of them was changed.",
      ...refused.slice(0, MAX_REFUSED),
      ...(more > 0 ? [`And ${more} more can't be applied.`] : []),
    ].join(" "),
  );
}

/**
 * Throws unless applying gives each category the new amount the call says,
 * which is the one the person said yes to: income, spending or another day
 * may have changed it since. Says the amounts it would give by now.
 */
export function checkAsPreviewed(
  asked: BudgetedChange["categories"],
  { categories }: AutomationsRehearsed,
  format: BudgetFormat,
): void {
  const others = asked.flatMap(({ categoryId, amount }, index) => {
    const now = categories.find((it) => it.categoryId === categoryId)?.amount;
    if (now === undefined) throw new ActualError("actual-error");
    return now === amount
      ? []
      : [
          `categories[${index}] would have ${say(now, format)}, not ${say(amount, format)}.`,
        ];
  });
  if (others.length === 0) return;
  const more = others.length - MAX_REFUSED;
  throw new ActualError("changed-since", {
    reason: [
      "None of them was changed: applied now, the automations give other amounts than the call says.",
      ...others.slice(0, MAX_REFUSED),
      ...(more > 0 ? [`And ${more} more would have another amount.`] : []),
      "Show the person what each would have now (list_budget_automations), and ask again.",
    ].join(" "),
  });
}
