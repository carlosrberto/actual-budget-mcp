// Where a schedule stands, case by case; days worked out by hand from
// Actual's `getStatus` and `getUpcomingDays` (see schedule-status.ts).

import { describe, expect, it } from "vitest";
import { standingOf, upcomingDays } from "./schedule-status.js";
import type { Recurrence, Schedule } from "./types.js";

const TODAY = "2026-12-15";

const WEEKLY: Recurrence = {
  frequency: "weekly",
  interval: 1,
  on: [],
  start: "2026-01-01",
  endDate: null,
  endsAfter: null,
  weekends: "kept",
};

/** A schedule falling on these days; a day ending in `*` is paid. */
function schedule(days: string[], fields: Partial<Schedule> = {}): Schedule {
  const occurrences = days.map((day) => ({
    date: day.replace("*", ""),
    paid: day.endsWith("*"),
  }));
  return {
    id: "s",
    name: null,
    payeeId: null,
    accountId: null,
    amount: null,
    nextDate: occurrences[0]?.date ?? null,
    completed: false,
    postsAutomatically: false,
    upcomingLength: "7",
    recurrence: null,
    occurrences,
    weekBefore: [],
    expanded: true,
    ...fields,
  };
}

describe("standingOf", () => {
  it.each([
    ["2026-12-15", "due"],
    ["2026-12-14", "missed"],
    ["2026-12-22", "upcoming"],
    ["2026-12-23", "scheduled"],
  ])("a payment on %s is %s", (day, status) => {
    expect(standingOf(schedule([day]), TODAY)).toEqual({
      status,
      nextDate: day,
      unpaid: [day],
    });
  });

  it.each([
    ["2026-12-14*", "completed"],
    ["2026-12-15*", "paid"],
    ["2026-12-16*", "paid"],
  ])("a one-off on %s has nothing left to pay: %s", (day, status) => {
    expect(standingOf(schedule([day]), TODAY)).toMatchObject({
      status,
      unpaid: [],
    });
  });

  it("a paid one still ahead stays paid, and the later ones aren't", () => {
    const weekly = schedule(["2026-12-15*", "2026-12-22"], {
      recurrence: WEEKLY,
    });
    expect(standingOf(weekly, TODAY)).toEqual({
      status: "paid",
      nextDate: "2026-12-15",
      unpaid: ["2026-12-22"],
    });
  });

  it("a date paid and gone by moves on to the first from today, as the app does", () => {
    const days = ["2026-12-01*", "2026-12-08", "2026-12-15", "2026-12-22"];
    expect(
      standingOf(schedule(days, { recurrence: WEEKLY }), TODAY),
    ).toMatchObject({
      status: "due",
      nextDate: "2026-12-15",
      unpaid: ["2026-12-15", "2026-12-22"],
    });
    // One that posts by itself would have posted the 8th.
    expect(
      standingOf(
        schedule(days, { recurrence: WEEKLY, postsAutomatically: true }),
        TODAY,
      ),
    ).toMatchObject({ status: "missed", nextDate: "2026-12-08" });
  });

  it("one paid to its end, or completed, has nothing next", () => {
    expect(
      standingOf(schedule(["2026-12-01*"], { recurrence: WEEKLY }), TODAY),
    ).toEqual({ status: "paid", nextDate: null, unpaid: [] });
    expect(
      standingOf(schedule(["2026-12-01"], { completed: true }), TODAY),
    ).toMatchObject({ status: "completed", unpaid: [] });
  });
});

describe("upcomingDays", () => {
  it.each([
    ["7", 7],
    ["3-day", 3],
    ["2-week", 14],
    // To the 31st; December's 31 days; to 1 January, and one more.
    ["currentMonth", 16],
    ["oneMonth", 31],
    ["1-month", 32],
    // 1 December 2026 to 1 December 2027, and one more.
    ["1-year", 366],
    ["0-day", 1],
    ["nonsense", 7],
    ["2-fortnight", 7],
  ])("%s is %i days", (length, days) => {
    expect(upcomingDays(length, TODAY)).toBe(days);
  });
});
