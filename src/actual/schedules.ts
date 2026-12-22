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
import { idOrNull, type Row, read, readPrefs, rowsData } from "./query.js";
import type { Recurrence, Schedule, ScheduleAmount } from "./types.js";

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
  const posted = rowsData(
    await read(() =>
      api.aqlQuery(
        api
          .q("transactions")
          .filter({ schedule: { $ne: null } })
          .select(["schedule", "date"])
          .options({ splits: "all" }),
      ),
    ),
  );
  const prefs = await readPrefs();
  const schedules: Schedule[] = [];
  for (const row of rows) {
    const nextDate = idOrNull(row.next_date);
    const lastPaid =
      posted
        .filter((paid) => paid.schedule === row.id)
        .map((paid) => String(paid.date))
        .sort()
        .at(-1) ?? "";
    const { dates, expanded } = await datesOf(row, nextDate, through);
    schedules.push({
      id: String(row.id),
      name: idOrNull(row.name),
      payeeId: idOrNull(row._payee),
      accountId: idOrNull(row._account),
      amount: amountOf(row),
      nextDate,
      completed: row.completed === true,
      postsAutomatically: row.posts_transaction === true,
      upcomingLength:
        idOrNull(row.custom_upcoming_length) ??
        idOrNull(prefs.upcomingScheduledTransactionLength) ??
        DEFAULT_UPCOMING_LENGTH,
      recurrence: recurrenceOf(row._date),
      occurrences: dates.map((date) => ({
        date,
        paid: lastPaid >= paidFrom(row, date),
      })),
      expanded,
    });
  }
  return schedules;
}

/** The earliest day a payment may have to count for the one due on `day`. */
function paidFrom(row: Row, day: string): string {
  const conditions = Array.isArray(row._conditions) ? row._conditions : [];
  const date = (conditions as Row[]).find((cond) => cond?.field === "date");
  const exact = date?.op === "is" || row.posts_transaction === true;
  return exact ? day : addDays(day, -2);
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
  const date = {
    ...config,
    ...(config.skipWeekend === true && config.weekendSolveMode == null
      ? { weekendSolveMode: "after" }
      : {}),
  } as unknown as DateConfig;
  try {
    const dates = await read(() =>
      api.getScheduleDates(date, { start: nextDate, end: through }),
    );
    const later = dates.filter((day) => day > nextDate);
    return { dates: [nextDate, ...later], expanded: true };
  } catch {
    // One recurrence Actual refuses (an interval of 0, say) must not
    // hide every other schedule.
    return { ...onlyNext, expanded: false };
  }
}

function isRecurring(date: unknown): date is Row {
  return typeof date === "object" && date !== null && "frequency" in date;
}

const integerOrNull = (value: unknown) =>
  typeof value === "number" && Number.isSafeInteger(value) ? value : null;

function amountOf(row: Row): ScheduleAmount | null {
  const amount = row._amount;
  if (typeof amount === "object" && amount !== null) {
    const from = integerOrNull((amount as Row).num1);
    const to = integerOrNull((amount as Row).num2);
    if (from === null || to === null) return null;
    return {
      kind: "range",
      from: Math.min(from, to),
      to: Math.max(from, to),
    };
  }
  const value = integerOrNull(amount);
  if (value === null) return null;
  const kind = row._amountOp === "isapprox" ? "approximate" : "exact";
  return { kind, from: value, to: value };
}

const FREQUENCIES = ["daily", "weekly", "monthly", "yearly"] as const;

function recurrenceOf(date: unknown): Recurrence | null {
  if (!isRecurring(date)) return null;
  const frequency = FREQUENCIES.find((name) => name === date.frequency);
  if (frequency === undefined) return null;
  const patterns = Array.isArray(date.patterns) ? (date.patterns as Row[]) : [];
  return {
    frequency,
    interval: integerOrNull(date.interval) ?? 1,
    on: patterns.flatMap(({ type, value }) => {
      const nth = integerOrNull(value);
      return typeof type === "string" && nth !== null
        ? [{ day: type, nth }]
        : [];
    }),
    start: String(date.start),
    endDate: date.endMode === "on_date" ? idOrNull(date.endDate) : null,
    endsAfter:
      date.endMode === "after_n_occurrences"
        ? integerOrNull(date.endOccurrences)
        : null,
    weekends:
      date.skipWeekend === true
        ? date.weekendSolveMode === "before"
          ? "moved-before"
          : "moved-after"
        : "kept",
  };
}
