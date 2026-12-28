import { expect, it } from "vitest";
import type { Schedule } from "../actual/index.js";
import { row } from "../testing/rows.js";
import { refOf, schedule } from "../testing/schedules.js";
import { earlyPaymentOf } from "./early-payment.js";

const DUE = "2027-01-05";
const PAID = { dueDate: DUE, amount: -9000 };

const linked = (id: string, date: string, amount = -9000) =>
  row({ id, date, amount, schedule: refOf(schedule()) });

/** The id of the early payment found among those rows. */
const found = (
  rows: ReturnType<typeof row>[],
  fields: Partial<Schedule> = {},
  paid = PAID,
) => earlyPaymentOf(schedule(fields), paid, rows)?.id;

it("finds one linked within the week before the day", () => {
  expect(found([linked("early", "2026-12-29")])).toBe("early");
  expect(found([linked("old", "2026-12-28")])).toBeUndefined();
  // On the day or later, Actual counts it.
  expect(found([linked("counted", DUE)])).toBeUndefined();
});

it("leaves out what another schedule has, or none", () => {
  const other = { id: "other", name: null };
  const rows = [
    row({ id: "a", date: "2027-01-02", amount: -9000, schedule: other }),
    row({ id: "b", date: "2027-01-02", amount: -9000 }),
  ];
  expect(found(rows)).toBeUndefined();
});

it("takes the amount paid, or one that the schedule could expect", () => {
  const amount = { kind: "approximate", from: -9000, to: -9000 } as const;
  const near = [linked("near", "2027-01-02", -9675)];
  expect(found(near, { amount })).toBe("near");
  expect(found(near)).toBeUndefined();
  expect(found(near, {}, { ...PAID, amount: -9675 })).toBe("near");
  const beyond = [linked("beyond", "2027-01-02", -9676)];
  expect(found(beyond, { amount })).toBeUndefined();
});

it("takes the first since the day before for that day's", () => {
  const weekly = { weekBefore: ["2026-12-29"] };
  const before = linked("before", "2026-12-29");
  expect(found([before], weekly)).toBeUndefined();
  // Late or early, nobody can tell.
  expect(found([linked("alone", "2027-01-02")], weekly)).toBeUndefined();
  expect(found([linked("early", "2027-01-02"), before], weekly)).toBe("early");
  const daily = { weekBefore: ["2027-01-02", "2027-01-03", "2027-01-04"] };
  const days = ["2027-01-04", "2027-01-03"].map((day) => linked(day, day));
  expect(found(days, daily)).toBeUndefined();
});

it("counts the days since a stored date that was left behind", () => {
  const behind = {
    nextDate: "2026-12-29",
    occurrences: [
      { date: "2026-12-29", paid: true },
      { date: DUE, paid: false },
    ],
  };
  expect(found([linked("before", "2026-12-29")], behind)).toBeUndefined();
});

it("finds none when the days before can't be told", () => {
  const rows = [linked("early", "2027-01-02")];
  expect(found(rows, { weekBefore: null })).toBeUndefined();
});
