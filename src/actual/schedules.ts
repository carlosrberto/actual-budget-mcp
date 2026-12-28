// The budget's schedules, with the days each one still falls on.
//
// Read in @actual-app/api 26.12.0 (loot-core's src/server/schedules/,
// src/shared/schedules.ts and the `schedules` view in
// src/server/aql/schema/, in dist/index.js), and relied on here:
//
// - `next_date` is stored: only the schedule service moves it on, when
//   some client syncs, and opening here never runs that service
//   (decision 0004). So it can be in the past: a payment missed, or one
//   paid since.
// - The app calls the occurrence at `next_date` paid when a transaction
//   linked to the schedule is dated on or after it; or up to two days
//   before, unless the date must match exactly or the schedule posts by
//   itself (`getHasTransactionsQuery`,
//   `getScheduleOccurrenceMatchStartDate`).
// - `getScheduleDates(date, { start, end })` expands a recurrence as the
//   app does, weekends moved; it reads nothing and writes nothing
//   (`api/schedule-dates-get`). It throws when a recurrence skips
//   weekends without saying which way; the app's editor starts with
//   "after", so that is what such a one gets.
// - How early a schedule shows as upcoming is its own setting, else the
//   `upcomingScheduledTransactionLength` pref, else 7 days.
// - `_payee`, `_account`, `_amount` and `_date` come from the schedule's
//   rule, null when the rule lacks the condition. An amount is a number,
//   or `{ num1, num2 }` for a range.

import * as api from "@actual-app/api";
import { addDays, isDay } from "./days.js";
import { ActualError } from "./errors.js";
import { isRecord } from "./plain-data.js";
import { idOrNull, type Row, read, readPrefs, rowsData } from "./query.js";
import type { StoredSchedule } from "./schedule-rules.js";
import { DAYS_BEFORE } from "./schedule-status.js";
import {
  amountOf,
  configOf,
  countsFrom,
  isRecurring,
  type LaterDay,
  type RuleCondition,
  recurrenceOf,
  termsOf,
} from "./schedule-terms.js";
import type { Schedule, ScheduleDates, ScheduleRef } from "./types.js";

type DateConfig = Parameters<typeof api.getScheduleDates>[0];

const DEFAULT_UPCOMING_LENGTH = "7";

export async function readSchedules(
  through: string,
): Promise<readonly Schedule[]> {
  if (!isDay(through)) {
    throw new ActualError("invalid-request", {
      reason: "Dates must be real days, written YYYY-MM-DD.",
    });
  }
  const rows = rowsData(
    await read(() => api.aqlQuery(api.q("schedules").select("*"))),
  );
  const { toSchedule } = await scheduleReader(through);
  const schedules: Schedule[] = [];
  for (const row of rows) schedules.push(await toSchedule(row));
  return schedules;
}

/**
 * One schedule, with what a change of it needs; null if there is none.
 * `without` are transactions to leave out of what pays it.
 */
export async function readSchedule(
  id: string,
  through: string,
  without: readonly string[] = [],
): Promise<StoredSchedule | null> {
  const [row] = rowsData(
    await read(() =>
      api.aqlQuery(api.q("schedules").filter({ id }).select("*")),
    ),
  );
  if (row === undefined) return null;
  const { toSchedule } = await scheduleReader(through, without);
  return {
    schedule: await toSchedule(row),
    terms: termsOf(conditionsOf(row)),
    splits: row._has_splits === true,
  };
}

/** The day a schedule has stored as its next, moved on or not. */
export async function readStoredNextDate(id: string): Promise<string | null> {
  const [row] = rowsData(
    await read(() =>
      api.aqlQuery(api.q("schedules").filter({ id }).select("next_date")),
    ),
  );
  return idOrNull(row?.next_date);
}

/** Every schedule not deleted, by its id and name. */
export async function readScheduleRefs(): Promise<readonly ScheduleRef[]> {
  const rows = rowsData(
    await read(() => api.aqlQuery(api.q("schedules").select(["id", "name"]))),
  );
  return rows.map((row) => ({ id: String(row.id), name: idOrNull(row.name) }));
}

/** Whether a schedule with that id was there and was deleted. */
export async function scheduleWasDeleted(id: string): Promise<boolean> {
  const rows = rowsData(
    await read(() =>
      api.aqlQuery(
        api
          .q("schedules")
          .filter({ id })
          .withDead()
          .select(["id", "tombstone"]),
      ),
    ),
  );
  return rows.some((row) => row.tombstone === true);
}

/**
 * The first day those dates fall on from `from` on; null when they are over
 * by then. Actual throws for a repetition that no day ever matches, as every
 * twelve months on the 30th from a February.
 */
export async function nextDayOf(
  dates: ScheduleDates,
  from: string,
): Promise<string | null> {
  if ("once" in dates) return dates.once >= from ? dates.once : null;
  const config = configOf(dates.repeats) as unknown as DateConfig;
  try {
    const [day] = await read(() =>
      api.getScheduleDates(config, { start: from, count: 1 }),
    );
    return day ?? null;
  } catch {
    throw new ActualError("invalid-request", {
      reason:
        "Actual finds no day for that repetition: check its start, its interval and its chosen days.",
    });
  }
}

/**
 * The first day after `day` for a schedule whose rule has that date condition
 * (`actualDate` of its terms). It is given to Actual as it is stored, so the
 * day is the one that `schedule/skip-next-date` moves it to
 * (`getNextDateAfter`, for both).
 */
export async function laterDayOf(
  actualDate: unknown,
  day: string,
): Promise<LaterDay> {
  const isOnce = typeof actualDate === "string" && isDay(actualDate);
  if (!isOnce && !isRecurring(actualDate)) return { kind: "unknown" };
  try {
    const [later] = await read(() =>
      api.getScheduleDates(actualDate as unknown as DateConfig, {
        start: addDays(day, 1),
        count: 1,
      }),
    );
    return later === undefined ? { kind: "none" } : { kind: "on", day: later };
  } catch {
    // A repetition that Actual can't work out either.
    return { kind: "unknown" };
  }
}

function conditionsOf(row: Row): readonly RuleCondition[] {
  const conditions = Array.isArray(row._conditions) ? row._conditions : [];
  return conditions.filter(isRecord) as unknown as RuleCondition[];
}

/** Makes schedules of rows, over what pays them, which is read once. */
async function scheduleReader(
  through: string,
  without: readonly string[] = [],
) {
  const paid = rowsData(
    await read(() =>
      api.aqlQuery(
        api
          .q("transactions")
          .filter({ schedule: { $ne: null } })
          .select(["id", "schedule", "date"])
          .options({ splits: "all" }),
      ),
    ),
  );
  const lastPaid = new Map<unknown, string>();
  for (const { id, schedule, date } of paid) {
    if (without.includes(String(id))) continue;
    const day = String(date);
    if (day > (lastPaid.get(schedule) ?? "")) lastPaid.set(schedule, day);
  }
  const prefs = await readPrefs();
  const toSchedule = async (row: Row): Promise<Schedule> => {
    const nextDate = idOrNull(row.next_date);
    const { approximateDay } = termsOf(conditionsOf(row));
    const postsAutomatically = row.posts_transaction === true;
    const { dates, expanded } = await datesOf(row, nextDate, through);
    return {
      id: String(row.id),
      name: idOrNull(row.name),
      payeeId: idOrNull(row._payee),
      accountId: idOrNull(row._account),
      amount: amountOf(row._amountOp, row._amount),
      nextDate,
      completed: row.completed === true,
      postsAutomatically,
      upcomingLength:
        idOrNull(row.custom_upcoming_length) ??
        idOrNull(prefs.upcomingScheduledTransactionLength) ??
        DEFAULT_UPCOMING_LENGTH,
      recurrence: recurrenceOf(row._date),
      occurrences: dates.map((date) => ({
        date,
        paid:
          (lastPaid.get(row.id) ?? "") >=
          countsFrom(date, approximateDay, postsAutomatically),
      })),
      weekBefore: await weekBefore(row._date, nextDate),
      expanded,
    };
  };
  return { toSchedule };
}

/** A recurrence as Actual can expand it, whichever way weekends go. */
const expandable = (config: Record<string, unknown>) =>
  ({
    ...config,
    ...(config.skipWeekend === true && config.weekendSolveMode == null
      ? { weekendSolveMode: "after" }
      : {}),
  }) as unknown as DateConfig;

/** The days it fell on in the week before `nextDate`; null if it can't be told. */
async function weekBefore(
  date: unknown,
  nextDate: string | null,
): Promise<readonly string[] | null> {
  if (nextDate === null) return null;
  // Paid once.
  if (typeof date === "string") return [];
  if (!isRecurring(date)) return null;
  try {
    const days = await read(() =>
      api.getScheduleDates(expandable(date), {
        start: addDays(nextDate, -DAYS_BEFORE),
        end: addDays(nextDate, -1),
      }),
    );
    return days.filter((day) => day < nextDate);
  } catch {
    return null;
  }
}

/** `nextDate`, and every later day the schedule falls on, up to `through`. */
async function datesOf(
  row: Row,
  nextDate: string | null,
  through: string,
): Promise<{ readonly dates: readonly string[]; readonly expanded: boolean }> {
  // What is next is worth knowing however far it is.
  if (nextDate === null) return { dates: [], expanded: true };
  const onlyNext = { dates: [nextDate], expanded: true };
  const config = row._date;
  if (nextDate > through || !isRecurring(config)) return onlyNext;
  try {
    const dates = await read(() =>
      api.getScheduleDates(expandable(config), {
        start: nextDate,
        end: through,
      }),
    );
    const later = dates.filter((day) => day > nextDate);
    return { dates: [nextDate, ...later], expanded: true };
  } catch {
    // One recurrence Actual refuses (an interval of 0, say) must not
    // hide every other schedule.
    return { ...onlyNext, expanded: false };
  }
}
