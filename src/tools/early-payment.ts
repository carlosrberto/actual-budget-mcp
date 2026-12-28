// Finds a payment of a schedule's next day that is there already, made early
// and linked, but which Actual doesn't count for that day: a link alone never
// moves the next date (decision 0040). Paying the day again would add it twice.
//
// A linked payment near the day may also be the one before's, which a daily or
// a weekly schedule always has. So the first since the day before is that
// day's, and only another is early. With one alone, nobody can tell a late
// payment from an early one, and it isn't taken for a duplicate.
//
// Its amount doesn't matter: a bill that changed is a common reason to link by
// hand, and the link says what it pays.

import { addDays } from "../actual/days.js";
import type { Schedule, Transaction } from "../actual/index.js";
import { DAYS_BEFORE } from "../actual/schedule-status.js";

/** How many days around a payment a likely duplicate is looked for. */
export const NEAR_DAYS = DAYS_BEFORE;

/**
 * The early payment of `dueDate`, the schedule's next day and not paid, among
 * the rows of its account; undefined when there is none, or it can't be told.
 */
export function earlyPaymentOf(
  { id, occurrences, weekBefore }: Schedule,
  dueDate: string,
  rows: readonly Transaction[],
): Transaction | undefined {
  if (weekBefore === null) return undefined;
  const near = addDays(dueDate, -NEAR_DAYS);
  const since = [...weekBefore, ...occurrences.map(({ date }) => date)]
    .filter((day) => day >= near && day < dueDate)
    .sort()
    .at(-1);
  const linked = rows
    .filter(
      ({ schedule, date }) =>
        schedule?.id === id && date >= (since ?? near) && date < dueDate,
    )
    .sort((one, other) => one.date.localeCompare(other.date));
  return linked[since === undefined ? 0 : 1];
}
