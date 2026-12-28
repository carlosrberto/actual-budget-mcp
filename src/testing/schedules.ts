// Schedules for unit tests: as a tool gets one, and as a change of one reads
// it. A plain monthly payment unless a test says otherwise. Only tests
// import it.

import type { StoredSchedule } from "../actual/schedule-rules.js";
import {
  amountCondition,
  dateCondition,
  type RuleCondition,
  termsOf,
} from "../actual/schedule-terms.js";
import type { Recurrence, Schedule, ScheduleRef } from "../actual/types.js";

export const SCHEDULE_ID = "3f2c8a10-5b7d-4e21-9c34-1a2b3c4d5e6f";

export const monthly = (
  start: string,
  more: Partial<Recurrence> = {},
): Recurrence => ({
  frequency: "monthly",
  interval: 1,
  on: [],
  start,
  endDate: null,
  endsAfter: null,
  weekends: "kept",
  ...more,
});

/** Expects 90.00 out of checking every month, next on 2027-01-05. */
export function schedule(fields: Partial<Schedule> = {}): Schedule {
  const nextDate =
    fields.nextDate === undefined ? "2027-01-05" : fields.nextDate;
  return {
    id: SCHEDULE_ID,
    name: "Rent",
    payeeId: "p1",
    accountId: "checking",
    amount: { kind: "exact", from: -9000, to: -9000 },
    nextDate,
    completed: false,
    postsAutomatically: false,
    upcomingLength: "7",
    recurrence: monthly("2026-01-05"),
    occurrences: nextDate === null ? [] : [{ date: nextDate, paid: false }],
    weekBefore: [],
    expanded: true,
    ...fields,
  };
}

/** As a transaction names the one it is linked to. */
export const refOf = ({ id, name }: Schedule): ScheduleRef => ({ id, name });

/** The same with its rule's conditions: those it should have, unless given. */
export function storedSchedule(
  fields: Partial<Schedule> = {},
  more: {
    readonly conditions?: readonly RuleCondition[];
    readonly splits?: boolean;
    readonly exactDay?: boolean;
  } = {},
): StoredSchedule {
  const one = schedule(fields);
  const { amount, recurrence, nextDate } = one;
  const dates =
    recurrence === null ? { once: nextDate ?? "" } : { repeats: recurrence };
  const conditions = more.conditions ?? [
    ...(amount === null ? [] : [amountCondition(amount)]),
    dateCondition(dates, more.exactDay !== true),
  ];
  return {
    schedule: one,
    terms: termsOf(conditions),
    splits: more.splits === true,
  };
}
