// Finds a payment of a schedule's next day that is there already, made early
// and linked, but which Actual doesn't count for that day: a link alone never
// moves the next date (decision 0040). Paying the day again would add it twice.
//
// A linked payment near the day may also be the one before's, which a daily or
// a weekly schedule always has. So the first since the day before is that
// day's, and only another is early. With one alone, nobody can tell a late
// payment from an early one, and it isn't taken for a duplicate.

import { addDays } from "../actual/days.js";
import type { Schedule, ScheduleAmount, Transaction } from "../actual/index.js";

/** How many days around a payment a likely duplicate is looked for. */
export const NEAR_DAYS = 7;

/** Whether a schedule that expects `expected` could have been paid with that. */
function isLike(expected: ScheduleAmount | null, amount: number): boolean {
  if (expected === null) return false;
  const { kind, from, to } = expected;
  // As Actual takes one that "is approximately" (26.12.0, loot-core's
  // src/shared/rules.ts, `getApproxNumberThreshold`).
  const more = kind === "approximate" ? Math.round(Math.abs(from) * 0.075) : 0;
  return amount >= from - more && amount <= to + more;
}

/**
 * The early payment of `dueDate`, the schedule's next day and not paid, among
 * the rows of its account; undefined when there is none, or it can't be told.
 */
export function earlyPaymentOf(
  { id, amount: expected, occurrences, weekBefore }: Schedule,
  { dueDate, amount }: { readonly dueDate: string; readonly amount: number },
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
  const early = since === undefined ? linked : linked.slice(1);
  return early.find(
    (row) => row.amount === amount || isLike(expected, row.amount),
  );
}
