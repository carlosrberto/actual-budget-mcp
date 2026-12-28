// A schedule's amount and dates, from Actual's conditions and back.

import { describe, expect, it } from "vitest";
import { monthly } from "../testing/schedules.js";
import {
  amountCondition,
  configOf,
  countsFrom,
  dateCondition,
  recurrenceOf,
  sameAmount,
  sameDates,
  termsOf,
} from "./schedule-terms.js";
import type { Recurrence, ScheduleAmount } from "./types.js";

const REPETITIONS: readonly Partial<Recurrence>[] = [
  { frequency: "daily", interval: 3 },
  { frequency: "weekly", weekends: "moved-before" },
  { frequency: "weekly", weekends: "moved-after" },
  { frequency: "yearly", endsAfter: 4 },
  { endDate: "2028-01-01" },
  {
    on: [
      { day: "day", nth: -1 },
      { day: "FR", nth: 2 },
    ],
  },
];

it.each(REPETITIONS)("says a repetition back as it was: %j", (some) => {
  const repeats = monthly("2027-01-05", some);
  expect(recurrenceOf(configOf(repeats))).toEqual(repeats);
});

it("leaves out what Actual doesn't look at, and reads what it left out", () => {
  const start = "2027-01-05";
  const patterns = [{ type: "day", value: 3 }];
  // Chosen days are a monthly one's alone.
  expect(recurrenceOf({ frequency: "weekly", start, patterns })).toEqual(
    monthly(start, { frequency: "weekly" }),
  );
  expect(recurrenceOf({ frequency: "monthly", start })).toEqual(monthly(start));
  expect(recurrenceOf({ frequency: "hourly", start })).toBeNull();
  expect(recurrenceOf(start)).toBeNull();
});

const EXACT = { kind: "exact", from: -5, to: -5 } as const;
const ABOUT = { kind: "approximate", from: 7, to: 7 } as const;
const AMOUNTS: readonly ScheduleAmount[] = [
  EXACT,
  ABOUT,
  { kind: "range", from: -9, to: -2 },
];

describe("termsOf", () => {
  const DAY = dateCondition({ once: "2027-01-05" }, true);

  it.each(AMOUNTS)("reads %j as it is written", (amount) => {
    const terms = termsOf([DAY, amountCondition(amount)]);
    expect(terms).toEqual({
      amount,
      dates: { once: "2027-01-05" },
      actualDate: "2027-01-05",
      canChange: { amount: true, dates: true },
      approximateDay: true,
    });
  });

  it.each([
    ["less than", [{ field: "amount", op: "lt", value: -5 }]],
    [
      "money out alone",
      [{ ...amountCondition(EXACT), options: { outflow: true } }],
    ],
    ["two of them", [amountCondition(EXACT), amountCondition(ABOUT)]],
    ["none", []],
  ])("doesn't change an amount set by hand to %s", (_, conditions) => {
    expect(termsOf([DAY, ...conditions]).canChange).toEqual({
      amount: false,
      dates: true,
    });
  });

  it.each([
    ["a month", { ...DAY, value: "2027-01" }],
    ["after a day", { ...DAY, op: "gt" }],
  ])("doesn't change a date set by hand to %s", (_, day) => {
    expect(termsOf([day]).canChange.dates).toBe(false);
  });
});

it("has the date Actual goes by, whatever else is asked of the date", () => {
  const since = { field: "date", op: "gte", value: "2020-01-01" };
  const { value } = dateCondition({ repeats: monthly("2027-01-05") }, true);
  const day = { field: "date", op: "isapprox", value };
  for (const conditions of [
    [since, day],
    [day, since],
  ]) {
    expect(termsOf(conditions)).toMatchObject({
      dates: null,
      actualDate: value,
    });
  }
  expect(termsOf([since]).actualDate).toBeNull();
});

it("counts a payment from two days before, unless the day is exact", () => {
  expect(countsFrom("2027-01-05", true, false)).toBe("2027-01-03");
  expect(countsFrom("2027-01-05", false, false)).toBe("2027-01-05");
  expect(countsFrom("2027-01-05", true, true)).toBe("2027-01-05");
});

it("tells terms apart, whatever the order of the chosen days", () => {
  const on = [
    { day: "day", nth: 1 },
    { day: "day", nth: 15 },
  ];
  const repeats = monthly("2027-01-05", { on });
  const turned = { ...repeats, on: on.toReversed() };
  expect(sameDates({ repeats }, { repeats: turned })).toBe(true);
  for (const some of REPETITIONS) {
    expect(sameDates({ repeats }, { repeats: { ...repeats, ...some } })).toBe(
      false,
    );
  }
  expect(sameDates({ repeats }, { once: "2027-01-05" })).toBe(false);
  expect(sameDates({ once: "2027-01-05" }, { once: "2027-01-05" })).toBe(true);
  expect(sameDates(null, null)).toBe(true);
  expect(sameDates(null, { once: "2027-01-05" })).toBe(false);
  for (const one of AMOUNTS) {
    for (const other of AMOUNTS) {
      expect(sameAmount(one, other)).toBe(one === other);
    }
  }
});
