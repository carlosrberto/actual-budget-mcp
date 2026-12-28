// Where a schedule stands on a day, as Actual's app shows it. Plain
// code on plain data, like format.ts: no library, so a tool can use it.
//
// Read in Actual 26.12.0 (loot-core's src/shared/schedules.ts,
// `getStatus` and `getUpcomingDays`; src/server/schedules/app.ts,
// `advanceSchedulesService`):
//
// - A schedule is judged by its next date: paid, else due today, missed
//   before today, upcoming within its upcoming length, else scheduled.
// - After a sync the app moves a paid recurring schedule on: one that
//   posts by itself to its next occurrence, any other to its first from
//   today. Reading here never runs that (decision 0004), so a stored
//   date can be one the app would have left behind: `standingOf` moves
//   on the same way, in the answer only. A one-off paid on a day gone by
//   is completed, as the app marks it then.

import {
  addDays,
  addMonths,
  daysBetween,
  firstDayOf,
  lastDayOf,
  monthOf,
} from "./days.js";
import type { Schedule, ScheduleOccurrence } from "./types.js";

export const SCHEDULE_STATUSES = [
  "completed",
  "paid",
  "due",
  "upcoming",
  "missed",
  "scheduled",
] as const;
export type ScheduleStatus = (typeof SCHEDULE_STATUSES)[number];

export interface Standing {
  readonly status: ScheduleStatus;
  /** The next payment's day; null when none is known. */
  readonly nextDate: string | null;
  /** The days it falls on and isn't paid for, missed ones first. */
  readonly unpaid: readonly string[];
}

/**
 * How many days ahead a schedule's days are read to know where it stands: one
 * paid long ago still finds its next date.
 */
export const STANDING_DAYS = 366;

/** How many days before its next date a schedule's earlier days are read. */
export const DAYS_BEFORE = 7;

const DEFAULT_DAYS = 7;

/** How many days ahead a schedule shows as upcoming. */
export function upcomingDays(length: string, today: string): number {
  const month = monthOf(today);
  if (length === "currentMonth") return daysBetween(today, lastDayOf(month));
  if (length === "oneMonth") {
    return daysBetween(firstDayOf(month), firstDayOf(addMonths(month, 1)));
  }
  const [count = "", unit] = length.split("-");
  const parsed = Number.parseInt(count, 10);
  if (Number.isNaN(parsed)) return DEFAULT_DAYS;
  if (unit === undefined) return parsed;
  const value = Math.max(1, parsed);
  // Actual counts these from the first of the month to the first of the
  // later month, and one more.
  const toMonth = (months: number) =>
    daysBetween(firstDayOf(month), firstDayOf(addMonths(month, months))) + 1;
  switch (unit) {
    case "day":
      return value;
    case "week":
      return value * 7;
    case "month":
      return toMonth(value);
    case "year":
      return toMonth(value * 12);
    default:
      return DEFAULT_DAYS;
  }
}

export function standingOf(schedule: Schedule, today: string): Standing {
  const { completed, nextDate } = schedule;
  if (completed) return { status: "completed", nextDate, unpaid: [] };
  const occurrences = movedOn(schedule, today);
  const [next] = occurrences;
  if (schedule.recurrence === null && next?.paid && next.date < today) {
    return { status: "completed", nextDate, unpaid: [] };
  }
  if (next === undefined) {
    return {
      status: schedule.occurrences.length > 0 ? "paid" : "scheduled",
      nextDate: null,
      unpaid: [],
    };
  }
  return {
    status: next.paid ? "paid" : statusOf(next.date, schedule, today),
    nextDate: next.date,
    unpaid: occurrences.filter(({ paid }) => !paid).map(({ date }) => date),
  };
}

/** The occurrences from the one the app would show as next. */
function movedOn(
  { occurrences, recurrence, postsAutomatically }: Schedule,
  today: string,
): readonly ScheduleOccurrence[] {
  const [next] = occurrences;
  if (recurrence === null || !next?.paid || next.date >= today) {
    return occurrences;
  }
  if (!postsAutomatically) return occurrences.filter((o) => o.date >= today);
  const stop = occurrences.findIndex((o) => !o.paid || o.date >= today);
  return stop === -1 ? [] : occurrences.slice(stop);
}

function statusOf(
  date: string,
  { upcomingLength }: Schedule,
  today: string,
): ScheduleStatus {
  if (date === today) return "due";
  if (date < today) return "missed";
  return date <= addDays(today, upcomingDays(upcomingLength, today))
    ? "upcoming"
    : "scheduled";
}
