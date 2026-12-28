// What a change of a schedule must be to be made, as plain checks over what
// the budget has (decision 0040). As those of write-rules.ts, they run in the
// worker, on the copy the change is made in.
//
// Read in Actual 26.12.0 (loot-core's src/server/schedules/app.ts and
// src/shared/schedules.ts, in @actual-app/api's dist/index.js), which takes
// each of these without a word:
// - dates that are all in the past: the last one becomes the next date, and
//   is missed at once (`getNextDate` looks back when nothing is ahead);
// - skipping a day with none after it, which changes nothing
//   (`getNextDateAfter`, `setNextDate`);
// - an amount of 0, and a range across it.
//
// What a payment does to the next date is as in the app's own posting
// (`postTransactionForSchedule`): one for a day still to come moves it on, or
// completes the schedule when that was the last. Left where it is, Actual
// moves it itself, once it takes the linked transaction for the payment. It
// doesn't take one that is dated too early (`getHasTransactionsQuery`), so
// that moves it on too.

import { addDays, isDay } from "./days.js";
import { ActualError } from "./errors.js";
import type { Standing } from "./schedule-status.js";
import {
  countsFrom,
  type ScheduleTerms,
  sameAmount,
  sameDates,
} from "./schedule-terms.js";
import type {
  Recurrence,
  Schedule,
  ScheduleAmount,
  ScheduleDates,
  ScheduleLink,
  SchedulePayment,
  ScheduleRef,
  ScheduleUpdate,
  Transaction,
} from "./types.js";
import {
  accountOf,
  type BudgetParts,
  invalid,
  MAX_CENTS,
} from "./write-rules.js";

/** A schedule as a change of it needs it. */
export interface StoredSchedule {
  readonly schedule: Schedule;
  readonly terms: ScheduleTerms;
  /** Its rule divides the payment among categories. */
  readonly splits: boolean;
}

const MAX_INTERVAL = 1000;
const MAX_OCCURRENCES = 10_000;
const MAX_NAME = 100;
const DAYS_BACK = 366 * 50;
const DAYS_AHEAD = 3653;
const WEEKDAYS = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];

export function existingSchedule(
  stored: StoredSchedule | null,
): StoredSchedule {
  if (stored !== null) return stored;
  throw new ActualError("not-found", { reason: "No schedule has that id." });
}

// The amount.

/** The way the money goes: -1 out, 1 in, 0 when it can't be told. */
function wayOf({ from, to }: ScheduleAmount): number {
  return Math.sign(from) === Math.sign(to) ? Math.sign(from) : 0;
}

/** Throws unless a schedule can expect that much. */
export function checkScheduleAmount(amount: ScheduleAmount): void {
  const { kind, from, to } = amount;
  for (const cents of [from, to]) {
    if (!Number.isSafeInteger(cents) || Math.abs(cents) > MAX_CENTS) {
      throw invalid("An amount must be a whole number of cents.");
    }
  }
  if (from === 0 && to === 0) throw invalid("The amount can't be 0.");
  if (kind !== "range") {
    if (from !== to) throw invalid("Only a range has two amounts.");
    return;
  }
  if (from >= to) {
    throw invalid("A range goes from one amount to a higher one.");
  }
  if (wayOf(amount) === 0) {
    throw invalid(
      "The amount can't be 0, nor a range across it: a range is all money out, or all money in.",
    );
  }
}

/** Throws when money out would become money in, or the reverse. */
function checkSameWay(expected: ScheduleAmount | null, amount: number): void {
  const way = expected === null ? 0 : wayOf(expected);
  if (way === 0 || way === Math.sign(amount)) return;
  const [is, asked] = way < 0 ? ["out", "in"] : ["in", "out"];
  throw invalid(
    `The schedule is for money ${is}, and this amount is money ${asked}. Money out is negative.`,
  );
}

// The dates.

function checkChosenDay({ day, nth }: Recurrence["on"][number]): void {
  const last = day === "day" ? 31 : 5;
  if (day !== "day" && !WEEKDAYS.includes(day)) {
    throw invalid(
      `In \`on\`, \`day\` is "day" or a weekday: ${WEEKDAYS.join(", ")}.`,
    );
  }
  if (nth !== -1 && !(Number.isInteger(nth) && nth >= 1 && nth <= last)) {
    throw invalid(
      `In \`on\`, \`nth\` is 1 to 31 for "day" and 1 to 5 for a weekday, or -1 for the last.`,
    );
  }
}

function checkRepeats(repeats: Recurrence, today: string): void {
  const { frequency, interval, on, start, endDate, endsAfter } = repeats;
  const within = (value: number, max: number) =>
    Number.isInteger(value) && value >= 1 && value <= max;
  if (!within(interval, MAX_INTERVAL)) {
    throw invalid(`\`interval\` is 1 to ${MAX_INTERVAL}.`);
  }
  if (on.length > 0 && frequency !== "monthly") {
    throw invalid("Only a monthly one has chosen days, in `on`.");
  }
  if (on.length > 31) throw invalid("`on` has at most 31 days.");
  on.forEach(checkChosenDay);
  if (!isDay(start) || (endDate !== null && !isDay(endDate))) {
    throw invalid("Dates must be real days, written YYYY-MM-DD.");
  }
  if (start < addDays(today, -DAYS_BACK)) {
    throw invalid("It starts more than fifty years ago: check the year.");
  }
  if (endDate !== null && endsAfter !== null) {
    throw invalid("Give `endDate` or `endsAfter`, not both.");
  }
  if (endDate !== null && endDate < start) {
    throw invalid("`endDate` is before `start`.");
  }
  if (endsAfter !== null && !within(endsAfter, MAX_OCCURRENCES)) {
    throw invalid(`\`endsAfter\` is 1 to ${MAX_OCCURRENCES}.`);
  }
}

/** Throws unless a schedule can have those dates: `nextDay` then finds one. */
export async function checkScheduleDates(
  dates: ScheduleDates,
  today: string,
  nextDay: (dates: ScheduleDates, from: string) => Promise<string | null>,
): Promise<void> {
  if ("repeats" in dates) checkRepeats(dates.repeats, today);
  else if (!isDay(dates.once)) {
    throw invalid("Dates must be real days, written YYYY-MM-DD.");
  }
  const first = await nextDay(dates, today);
  if (first === null) {
    throw invalid("With those dates it has no day from today on.");
  }
  if (first > addDays(today, DAYS_AHEAD)) {
    throw invalid(
      "Its first day would be more than ten years ahead: check the year.",
    );
  }
}

// Changing one.

const BY_HAND =
  "This schedule's rule was changed by hand in Actual in a way this server doesn't change. Edit it there.";
const COMPLETED = "That schedule is completed.";

/** Of what is asked, what the schedule doesn't have so already. */
export function pendingTerms(
  { amount, dates }: ScheduleTerms,
  { to }: ScheduleUpdate,
): ScheduleUpdate["to"] {
  return {
    ...(to.amount === undefined || sameAmount(amount, to.amount)
      ? {}
      : { amount: to.amount }),
    ...(to.dates === undefined || sameDates(dates, to.dates)
      ? {}
      : { dates: to.dates }),
  };
}

/** Throws unless what is `pending` can be changed; new dates are looked at apart. */
export function checkScheduleUpdate(
  { schedule, terms }: StoredSchedule,
  { current, to }: ScheduleUpdate,
  pending: ScheduleUpdate["to"],
): void {
  if (schedule.completed) {
    throw invalid(`${COMPLETED} Nothing was changed.`);
  }
  if (
    (pending.amount !== undefined && !terms.canChange.amount) ||
    (pending.dates !== undefined && !terms.canChange.dates)
  ) {
    throw invalid(BY_HAND);
  }
  if (pending.amount !== undefined) {
    checkScheduleAmount(pending.amount);
    checkSameWay(terms.amount, pending.amount.from);
  }
  // One that has what is asked already needn't be what it was; nor can the
  // call say what was changed by hand, which stays.
  const amountStays =
    !terms.canChange.amount ||
    sameAmount(terms.amount, current.amount) ||
    (to.amount !== undefined && pending.amount === undefined);
  const datesStay =
    !terms.canChange.dates ||
    sameDates(terms.dates, current.dates) ||
    (to.dates !== undefined && pending.dates === undefined);
  if (!amountStays || !datesStay) {
    const what = [
      ...(amountStays ? [] : ["amount"]),
      ...(datesStay ? [] : ["dates"]),
    ].join(" and the ");
    throw new ActualError("changed-since", {
      reason: `The schedule hasn't the ${what} that \`current\` says: read it again, show it to the person, and say what it has.`,
    });
  }
}

/** Whether it has what was asked for. */
export function hasTerms(
  { amount, dates }: ScheduleTerms,
  asked: ScheduleUpdate["to"],
): boolean {
  return (
    (asked.amount === undefined || sameAmount(amount, asked.amount)) &&
    (asked.dates === undefined || sameDates(dates, asked.dates))
  );
}

// Its next day.

/**
 * Throws unless `day` is the schedule's next one, and isn't paid. `standing`
 * is where Actual's app would show it, which the stored date may be behind.
 */
export function checkNextDay(
  { occurrences }: Schedule,
  { status, nextDate }: Standing,
  day: string,
): void {
  if (status === "completed") throw invalid(COMPLETED);
  if (nextDate === null) {
    throw invalid("That schedule has no next day that is known.");
  }
  const paid = occurrences.some((it) => it.date === day && it.paid);
  if (paid) throw invalid("That day is paid already.");
  if (day !== nextDate) {
    throw new ActualError("changed-since", {
      reason: `Its next day is ${nextDate}, not ${day}: only the next one can be paid or skipped.`,
    });
  }
}

export const NO_LATER_DAY =
  "It has no later day. To end it, complete it in Actual.";

/** Its days can't be told, which isn't to have none. */
export const UNKNOWN_LATER_DAY =
  "This schedule's rule was changed by hand in Actual so that its later days can't be told here. Nothing was changed: do it in Actual.";

/** Whether a payment is dated early enough, or for a day far enough, to move the next date on. */
export function movesOn(
  { schedule, terms }: StoredSchedule,
  { dueDate, date }: Pick<SchedulePayment, "dueDate" | "date">,
  today: string,
): boolean {
  return dueDate > today || !paysDay({ schedule, terms }, dueDate, date);
}

/** Whether Actual takes a linked transaction of that date for the payment due on `day`. */
export function paysDay(
  { schedule, terms }: Pick<StoredSchedule, "schedule" | "terms">,
  day: string,
  date: string,
): boolean {
  const { postsAutomatically } = schedule;
  return date >= countsFrom(day, terms.approximateDay, postsAutomatically);
}

/** Throws unless the schedule can be paid with one transaction; its account. */
export function checkPayable(
  { schedule, splits }: StoredSchedule,
  { amount }: SchedulePayment,
  parts: BudgetParts,
): string {
  const { accountId } = schedule;
  if (accountId === null) {
    throw invalid(
      "That schedule has no account: add its payment with create_transaction, and link it with update_transaction_schedule.",
    );
  }
  if (accountOf(accountId, parts).closed) {
    throw invalid("That schedule's account is closed.");
  }
  if (splits) {
    throw invalid(
      "That schedule divides its payment. Add it with create_transaction and `splits`: it is linked by itself.",
    );
  }
  checkSameWay(schedule.amount, amount);
  return accountId;
}

// Linking.

/** Throws unless the rows, both sides of a transfer, can be linked as asked. */
export function checkLink(
  rows: readonly Transaction[],
  { from, to }: ScheduleLink,
  parts: BudgetParts,
): void {
  for (const { accountId, schedule } of rows) {
    if (accountOf(accountId, parts).closed) {
      throw invalid("That transaction's account is closed.");
    }
    const id = schedule?.id ?? null;
    if (id !== from && id !== to) {
      throw new ActualError("changed-since", {
        reason:
          "The transaction isn't linked to the schedule to be replaced: read it again, and say which one it has.",
      });
    }
  }
}

/** Throws for a row that pays no schedule, whatever is asked. */
export function checkCanPay({ parentId, startingBalance }: Transaction): void {
  if (parentId !== null) {
    throw invalid(
      "That is a part of a split: give the split's id, as the whole pays the schedule.",
    );
  }
  if (startingBalance) {
    throw invalid(
      "That is the account's starting balance, which pays no schedule.",
    );
  }
}

// Creating one.

/** Actual takes two names that differ in upper and lower case, or in spaces. */
export function checkScheduleName(
  name: string,
  schedules: readonly ScheduleRef[],
): void {
  if (name.trim() !== name || name === "" || name.length > MAX_NAME) {
    throw invalid(
      `A schedule's name must have 1 to ${MAX_NAME} characters, and no spaces around it.`,
    );
  }
  if (!/^[^\p{Cc}\p{Zl}\p{Zp}]*$/u.test(name)) {
    throw invalid("A schedule's name must be one line.");
  }
  const fold = (text: string) => text.trim().toLocaleLowerCase("en-US");
  if (
    schedules.some((it) => it.name !== null && fold(it.name) === fold(name))
  ) {
    throw invalid("A schedule already has that name.");
  }
}
