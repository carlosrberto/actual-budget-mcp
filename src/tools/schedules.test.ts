// The tools that change schedules, over a fake budget: what an argument
// becomes, what is refused before anything is changed, and what the log
// keeps. What the budget refuses is the adapter's
// (src/actual/change-kinds/schedules.test.ts).

import { describe, expect, it } from "vitest";
import { changeArgsOf } from "../testing/change-args.js";
import { PAYEE_ID, ROW_ID, setup } from "../testing/change-tool.js";
import { row } from "../testing/rows.js";
import { monthly, SCHEDULE_ID, schedule } from "../testing/schedules.js";
import { createSchedule } from "./create-schedule.js";
import { createSchedulePayment } from "./create-schedule-payment.js";
import { updateSchedule } from "./update-schedule.js";
import { updateScheduleNextDate } from "./update-schedule-next-date.js";
import { updateTransactionSchedule } from "./update-transaction-schedule.js";

const about = { kind: "approximate", from: -9000, to: -9000 } as const;

it("links by the schedule's name, and logs the one it replaced", async () => {
  const { call, linked, logged } = setup(updateTransactionSchedule);
  const args = changeArgsOf("update_transaction_schedule");
  expect(await call(args)).toMatchObject({
    changed: true,
    schedule: { name: "Rent", nextDate: "2027-01-05" },
    paysNextDate: false,
  });
  await call({ ...args, schedule: null, currentSchedule: SCHEDULE_ID });
  expect(linked).toEqual([
    { transactionId: ROW_ID, from: null, to: SCHEDULE_ID },
    { transactionId: ROW_ID, from: SCHEDULE_ID, to: null },
  ]);
  expect(logged).toMatchObject([
    { ids: [ROW_ID, SCHEDULE_ID] },
    { ids: [ROW_ID], before: { schedule: SCHEDULE_ID } },
  ]);
  expect(JSON.stringify(logged)).not.toContain("Rent");
});

it("finds a schedule without a name by its id alone", async () => {
  const { call, refused } = setup(updateScheduleNextDate, {
    schedules: async () => [schedule({ name: null })],
  });
  const skipDate = "2027-01-05";
  await call({ schedule: SCHEDULE_ID, skipDate });
  for (const wanted of ["Rent", " "]) {
    const { code } = await refused({ schedule: wanted, skipDate });
    expect(code).toBe("not-found");
  }
});

describe("update_schedule", () => {
  const ARGS = changeArgsOf("update_schedule");

  it("takes amounts with their sign, a range in any order, and dates as listed", async () => {
    const { call, rescheduled } = setup(updateSchedule);
    await call({
      ...ARGS,
      changes: {
        amount: { kind: "range", from: "-40", to: "-60.5" },
        dates: { repeats: { frequency: "weekly", start: "2027-01-08" } },
      },
    });
    expect(rescheduled).toEqual([
      {
        scheduleId: SCHEDULE_ID,
        current: {
          amount: { kind: "exact", from: -9000, to: -9000 },
          dates: { repeats: monthly("2026-01-05") },
        },
        to: {
          amount: { kind: "range", from: -6050, to: -4000 },
          dates: { repeats: monthly("2027-01-08", { frequency: "weekly" }) },
        },
      },
    ]);
  });

  it("refuses no change without opening the budget, and a range of one amount", async () => {
    const { refused, opened, rescheduled } = setup(updateSchedule);
    expect((await refused({ ...ARGS, changes: {} })).message).toMatch(
      /Say what to change/,
    );
    expect(opened()).toBe(0);
    const amount = { kind: "range", from: "-5", to: "-5.00" };
    const same = await refused({ ...ARGS, changes: { amount } });
    expect(same.message).toMatch(/two different amounts/);
    expect(rescheduled).toEqual([]);
  });
});

describe("create_schedule_payment", () => {
  const ARGS = changeArgsOf("create_schedule_payment");

  it("pays what the schedule says exactly, and else what is said", async () => {
    const exact = setup(createSchedulePayment);
    await exact.call(ARGS);
    expect(exact.paid).toMatchObject([
      { scheduleId: SCHEDULE_ID, amount: -9000, fillFromRules: true },
    ]);
    const schedules = async () => [schedule({ amount: about })];
    const { call, refused, paid } = setup(createSchedulePayment, { schedules });
    expect((await refused(ARGS)).message).toMatch(/say what was paid/);
    await call({ ...ARGS, amount: "-91.5", applyRules: false });
    expect(paid).toMatchObject([{ amount: -9150 }]);
    expect(paid[0]).not.toHaveProperty("fillFromRules");
  });

  it("refuses a day still to come, by more than the clocks may differ", async () => {
    const { call, refused, opened } = setup(createSchedulePayment);
    expect((await refused({ ...ARGS, date: "2026-12-24" })).message).toMatch(
      /still to come/,
    );
    expect(opened()).toBe(0);
    await call({ ...ARGS, date: "2026-12-23" });
  });

  it("refuses one that may be there, unless it is linked or told to be another", async () => {
    const near = row({ id: "there", date: "2026-12-27", amount: -9000 });
    const { call, refused } = setup(createSchedulePayment, {
      transactions: async () => [near],
    });
    const { code, message } = await refused(ARGS);
    expect(code).toBe("possible-duplicate");
    expect(message).toContain("the id there");
    await call({ ...ARGS, allowDuplicate: true });
    await setup(createSchedulePayment, {
      transactions: async () => [{ ...near, date: "2026-12-28" }],
    }).call(ARGS);
    const paidBefore = { ...near, schedule: { id: SCHEDULE_ID, name: "Rent" } };
    await setup(createSchedulePayment, {
      transactions: async () => [paidBefore, row({ amount: -1 })],
    }).call(ARGS);
  });

  it("looks around the day it was paid for an unlinked one", async () => {
    const late = { ...ARGS, dueDate: "2026-12-01" };
    const withOne = (date: string) =>
      setup(createSchedulePayment, {
        schedules: async () => [schedule({ nextDate: "2026-12-01" })],
        transactions: async () => [row({ date, amount: -9000 })],
      });
    // Near the day it was due, and long before it was paid.
    await withOne("2026-12-12").call(late);
    const { code } = await withOne("2026-12-13").refused(late);
    expect(code).toBe("possible-duplicate");
  });

  it("refuses the day again when a linked one paid it with another amount", async () => {
    const { refused, paid } = setup(createSchedulePayment, {
      transactions: async () => [
        row({
          id: "early",
          date: "2027-01-02",
          amount: -9500,
          schedule: { id: SCHEDULE_ID, name: "Rent" },
        }),
      ],
    });
    // Without an amount: the schedule's own, 90.00.
    const { code, message } = await refused(ARGS);
    expect(code).toBe("possible-duplicate");
    expect(message).toContain("the id early");
    expect(paid).toEqual([]);
  });

  it("refuses the day again when an early payment of it is linked", async () => {
    const early = row({
      id: "early",
      date: "2027-01-02",
      amount: -9000,
      schedule: { id: SCHEDULE_ID, name: "Rent" },
    });
    const transactions = async () => [early];
    const { call, refused, paid } = setup(createSchedulePayment, {
      transactions,
    });
    const { code, message } = await refused(ARGS);
    expect(code).toBe("possible-duplicate");
    expect(message).toContain("the id early");
    expect(message).toContain("update_schedule_next_date");
    expect(paid).toEqual([]);
    await call({ ...ARGS, allowDuplicate: true });
    // A day already paid, or not the next, is the adapter's to refuse.
    const occurrences = [{ date: "2027-01-05", paid: true }];
    await setup(createSchedulePayment, {
      transactions,
      schedules: async () => [schedule({ occurrences })],
    }).call(ARGS);
    const once = await setup(createSchedulePayment, {
      transactions,
      schedules: async () => [schedule({ recurrence: null })],
    }).refused(ARGS);
    expect(once.message).not.toContain("update_schedule_next_date");
  });

  it("lets a repeat with the same key through", async () => {
    const first = setup(createSchedulePayment);
    await first.call(ARGS);
    const schedule = { id: SCHEDULE_ID, name: "Rent" };
    const there = [
      row({ id: first.paid[0]?.id ?? "", amount: -9000, schedule }),
      row({ id: "early", date: "2027-01-02", amount: -9000, schedule }),
    ];
    const again = setup(createSchedulePayment, {
      transactions: async () => there,
    });
    await again.call(ARGS);
    expect(again.paid).toHaveLength(1);
  });
});

describe("create_schedule", () => {
  const ARGS = changeArgsOf("create_schedule");
  const { payee: _, ...NOBODY } = ARGS;

  it("takes a payee there is, a new one, or another account", async () => {
    const { call, planned, logged } = setup(createSchedule);
    await call(ARGS);
    const made = await call({ ...NOBODY, newPayee: " Film Club " });
    await call({ ...NOBODY, transferTo: "Account card" });
    expect(planned.map(({ payee }) => payee)).toEqual([
      { id: "p2" },
      { newName: "Film Club" },
      { id: "p3" },
    ]);
    expect(planned[0]).toMatchObject({ postsAutomatically: false });
    expect(made).toMatchObject({ schedule: { payee: { name: "Film Club" } } });
    expect(logged[1]?.ids).toContain(PAYEE_ID);
  });

  it("refuses none or two of them, and an account given as a payee", async () => {
    const { refused, planned } = setup(createSchedule);
    for (const args of [NOBODY, { ...ARGS, transferTo: "Account card" }]) {
      expect((await refused(args)).message).toMatch(/exactly one/);
    }
    const account = await refused({ ...ARGS, payee: "Account card" });
    expect(account.message).toMatch(/transferTo/);
    expect(planned).toEqual([]);
  });

  it("refuses a likely twin that isn't over", async () => {
    const twin = {
      ...ARGS,
      payee: "p1",
      amount: { kind: "approximate", amount: "-90" },
    };
    const { refused, call } = setup(createSchedule);
    expect((await refused(twin)).code).toBe("possible-duplicate");
    await call({ ...twin, allowDuplicate: true });
    await setup(createSchedule, {
      schedules: async () => [schedule({ completed: true })],
    }).call(twin);
  });
});
