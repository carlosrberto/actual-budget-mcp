// The changes of schedules over a fake copy: what each writes, what it
// refuses, and what is unconfirmed. That Actual does it is tested end to end
// (test/e2e/writes-user-q.test.ts).

import { beforeEach, describe, expect, it } from "vitest";
import { ACCOUNTS, GROUPS, PAYEES } from "../../testing/budget.js";
import { row } from "../../testing/rows.js";
import {
  monthly,
  refOf,
  SCHEDULE_ID,
  schedule,
  storedSchedule,
} from "../../testing/schedules.js";
import { MALFORMED } from "../plain-data.js";
import type { StoredSchedule } from "../schedule-rules.js";
import type { LaterDay } from "../schedule-terms.js";
import type {
  NewSchedule,
  Schedule,
  SchedulePayment,
  ScheduleUpdate,
  Transaction,
} from "../types.js";
import { createSchedule } from "./create-schedule.js";
import type { ChangeCopy, ChangeWriter } from "./kind.js";
import { paySchedule } from "./pay-schedule.js";
import { setSchedule } from "./set-schedule.js";
import { skipSchedule } from "./skip-schedule.js";
import { updateSchedule } from "./update-schedule.js";

const TODAY = "2026-12-28";
const DUE = "2027-01-05";
const ID = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
const OTHER = ID.replace("7c", "8c");

let rows: Map<string, Transaction>;
let stored: StoredSchedule | null;
/** What the schedule is once the change is made. */
let after: StoredSchedule | null;
let unpaid: StoredSchedule | null;
let nextDay: string | null;
let unknown: boolean;
let written: unknown[];
let deleted: boolean;

function copyOf(): ChangeCopy {
  const wrote =
    (name: string) =>
    async (...args: unknown[]) => {
      written.push([name, ...args]);
      return null;
    };
  const write = {
    askRules: async () => ({
      outcome: { ruled: { category: "food" } },
      found: { scheduleId: null, notChecked: null },
    }),
    add: async (added: readonly Record<string, unknown>[], found: unknown) => {
      written.push(["add", added.map(({ id }) => id), found]);
      for (const it of added) {
        rows.set(
          String(it.id),
          row({
            id: String(it.id),
            accountId: String(it.account),
            date: String(it.date),
            amount: Number(it.amount),
            cleared: it.cleared === true,
            categoryId: (it.category as string | undefined) ?? null,
            transferId: (it.transfer_id as string | undefined) ?? null,
            schedule: refOf(schedule()),
          }),
        );
      }
      return null;
    },
    update: async (...changed: { id: string; schedule: string | null }[]) => {
      written.push(["update", ...changed]);
      for (const { id, schedule: to } of changed) {
        const was = rows.get(id);
        const ref = to === null ? null : { id: to, name: null };
        if (was !== undefined) rows.set(id, { ...was, schedule: ref });
      }
    },
    updateSchedule: wrote("updateSchedule"),
    skipSchedule: wrote("skipSchedule"),
    completeSchedule: wrote("completeSchedule"),
    createSchedule: wrote("createSchedule"),
    payeeIdOf: async (payee: { id?: string } | null) => payee?.id ?? "made",
  } as unknown as ChangeWriter;
  const commit: ChangeCopy["commit"] = async (make) => {
    await make(write);
    stored = after;
  };
  const transaction = async (id: string) => {
    const found = rows.get(id);
    return found === undefined ? null : { transaction: found };
  };
  return {
    transaction,
    wasDeleted: async () => deleted,
    scheduleWasDeleted: async () => deleted,
    today: () => TODAY,
    schedule: async (id: string, without: readonly string[] = []) => {
      if (id !== SCHEDULE_ID || stored === null) return null;
      return without.length > 0 && unpaid !== null ? unpaid : stored;
    },
    scheduleRefs: async () => [{ id: "other", name: "Gym " }],
    nextDay: async () => nextDay,
    laterDay: async (): Promise<LaterDay> =>
      unknown
        ? { kind: "unknown" }
        : nextDay === null
          ? { kind: "none" }
          : { kind: "on", day: nextDay },
    payees: async () => PAYEES,
    budget: async () => ({
      accounts: ACCOUNTS,
      payees: [
        ...PAYEES,
        { id: "p4", name: "Account checking", transferAccountId: "checking" },
      ],
      categoryIds: new Set(
        GROUPS.flatMap(({ categories }) => categories.map(({ id }) => id)),
      ),
    }),
    commit,
    change: async (
      id: string,
      make: (write: ChangeWriter) => Promise<unknown>,
    ) => {
      await commit(make);
      return {
        transaction: (await transaction(id))?.transaction,
        changed: true,
      };
    },
    readBack: (use: () => Promise<unknown>) => use(),
  } as unknown as ChangeCopy;
}

beforeEach(() => {
  rows = new Map();
  stored = storedSchedule();
  after = stored;
  unpaid = null;
  unknown = false;
  nextDay = "2027-02-05";
  written = [];
  deleted = false;
});

/** That schedule now, and also once the change is made. */
const having = (...args: Parameters<typeof storedSchedule>) => {
  stored = storedSchedule(...args);
  after = stored;
};

/** Refused for that reason, with nothing written. */
async function refused(making: Promise<unknown>, code: string, said: RegExp) {
  await expect(making).rejects.toMatchObject({
    code,
    reason: expect.stringMatching(said),
  });
  expect(written).toEqual([]);
}

describe("linking a transaction", () => {
  const link = (from: string | null, to: string | null) =>
    setSchedule.make({ transactionId: ID, from, to }, copyOf());
  const there = (fields: Partial<Transaction> = {}) =>
    rows.set(ID, row({ id: ID, date: "2026-12-20", ...fields }));

  it("writes the schedule alone, and says if it pays the next day", async () => {
    // Two days early is enough, three aren't; nor two, when it posts by itself.
    for (const [date, fields, pays] of [
      ["2027-01-03", {}, true],
      ["2027-01-02", {}, false],
      ["2027-01-03", { postsAutomatically: true }, false],
      ["2027-01-05", { postsAutomatically: true }, true],
      ["2027-01-05", { completed: true }, null],
    ] as const) {
      there({ date });
      having(fields);
      written = [];
      expect(await link(null, SCHEDULE_ID)).toMatchObject({
        changed: true,
        previous: null,
        paysNextDate: pays,
      });
      expect(written).toEqual([["update", { id: ID, schedule: SCHEDULE_ID }]]);
    }
  });

  it("links both sides of a transfer, and a side left out before", async () => {
    there({ transferId: OTHER, schedule: refOf(schedule()) });
    rows.set(OTHER, row({ id: OTHER, transferId: ID }));
    const linked = await link(null, SCHEDULE_ID);
    expect(linked).toMatchObject({ changed: true, otherId: OTHER });
    expect(written).toHaveLength(1);
    expect(
      setSchedule.touched(linked, {
        transactionId: ID,
        from: null,
        to: SCHEDULE_ID,
      })?.ids,
    ).toEqual([ID, OTHER, SCHEDULE_ID]);
    written = [];
    expect((await link(null, SCHEDULE_ID)).changed).toBe(false);
    expect(written).toEqual([]);
  });

  it("answers a repeat as the first, by the schedule without that payment", async () => {
    there({ date: DUE, schedule: refOf(schedule()) });
    having({ nextDate: "2027-02-05" });
    unpaid = storedSchedule();
    expect(await link(null, SCHEDULE_ID)).toMatchObject({
      changed: false,
      paysNextDate: true,
    });
  });

  it("refuses another link, a schedule that isn't there, and rows that pay none", async () => {
    there({ schedule: { id: "another", name: null } });
    await refused(link(null, SCHEDULE_ID), "changed-since", /read it again/);
    await refused(link(null, "nothing"), "not-found", /No schedule/);
    there({ parentId: "whole" });
    await refused(
      link(null, SCHEDULE_ID),
      "invalid-request",
      /part of a split/,
    );
    there({ startingBalance: true });
    await refused(link(null, null), "invalid-request", /starting balance/);
    there({ accountId: "old" });
    await refused(link(null, SCHEDULE_ID), "invalid-request", /closed/);
  });
});

describe("changing a schedule", () => {
  const RENT = { kind: "exact", from: -9000, to: -9000 } as const;
  const DEARER = { kind: "exact", from: -9500, to: -9500 } as const;
  const repeats = monthly("2026-01-05");
  const later = { repeats: monthly("2026-01-10") };
  const change = (
    to: ScheduleUpdate["to"],
    current: Partial<ScheduleUpdate["current"]> = {},
  ) =>
    updateSchedule.make(
      {
        scheduleId: SCHEDULE_ID,
        current: { amount: RENT, dates: { repeats }, ...current },
        to,
      },
      copyOf(),
    );

  it("writes only what isn't so already", async () => {
    after = storedSchedule({ amount: DEARER });
    expect(await change({ amount: DEARER, dates: { repeats } })).toMatchObject({
      changed: true,
      previous: { amount: RENT },
    });
    expect(written).toEqual([
      ["updateSchedule", SCHEDULE_ID, { amount: DEARER }, true],
    ]);
    written = [];
    // Whatever it says the schedule is: a repeat.
    expect((await change({ amount: DEARER })).changed).toBe(false);
    expect(written).toEqual([]);
  });

  it("is unconfirmed when it isn't so after", async () => {
    await expect(change({ amount: DEARER })).rejects.toMatchObject({
      code: "write-unconfirmed",
    });
  });

  it("refuses what isn't what the call says, though it isn't to change", async () => {
    await refused(
      change({ amount: DEARER }, { dates: later }),
      "changed-since",
      /the dates that/,
    );
    await refused(
      change({ dates: later }, { amount: DEARER }),
      "changed-since",
      /the amount that/,
    );
  });

  it("refuses an amount no schedule should have", async () => {
    const amount = (kind: "exact" | "range", from: number, to = from) =>
      change({ amount: { kind, from, to } });
    await refused(amount("exact", 9000), "invalid-request", /money out/);
    await refused(amount("exact", 0), "invalid-request", /be 0/);
    await refused(amount("exact", 1.5), "invalid-request", /whole number/);
    await refused(amount("range", -5, 5), "invalid-request", /across it/);
    await refused(amount("range", -5, 0), "invalid-request", /across it/);
    await refused(amount("range", -5, -5), "invalid-request", /higher/);
    await refused(amount("exact", -5, -4), "invalid-request", /two amounts/);
  });

  it.each([
    [{ interval: 0 }, /interval/],
    [{ interval: 1001 }, /interval/],
    [{ frequency: "weekly", on: [{ day: "day", nth: 1 }] }, /monthly/],
    [{ on: [{ day: "day", nth: 32 }] }, /nth/],
    [{ on: [{ day: "MO", nth: 6 }] }, /nth/],
    [{ on: [{ day: "Monday", nth: 1 }] }, /weekday/],
    [{ start: "2026-02-30" }, /real days/],
    [{ start: "0206-01-05" }, /check the year/],
    [{ endDate: "2025-01-01" }, /before `start`/],
    [{ endDate: "2028-01-01", endsAfter: 2 }, /not both/],
    [{ endsAfter: 0 }, /endsAfter/],
  ] as const)("refuses a repetition with %j", async (some, said) => {
    const dates = { repeats: { ...repeats, ...some } };
    await refused(change({ dates }), "invalid-request", said);
  });

  it("refuses dates with no day from today on, or far too late a one", async () => {
    nextDay = null;
    await refused(change({ dates: later }), "invalid-request", /no day from/);
    nextDay = "2037-01-05";
    await refused(change({ dates: later }), "invalid-request", /ten years/);
  });

  it("refuses one that is over, or changed by hand, but for the rest of it", async () => {
    having({ completed: true });
    await refused(change({ amount: DEARER }), "invalid-request", /completed/);
    const conditions = [
      { field: "date", op: "isapprox", value: "2027-01-05" },
      { field: "amount", op: "lt", value: -9000 },
    ];
    having({ amount: null, recurrence: null }, { conditions });
    await refused(change({ amount: DEARER }), "invalid-request", /by hand/);
    after = storedSchedule({ nextDate: "2027-01-10", recurrence: null });
    const once = await change(
      { dates: { once: "2027-01-10" } },
      { amount: null, dates: { once: "2027-01-05" } },
    );
    expect(once.changed).toBe(true);
  });
});

describe("skipping a day", () => {
  const skip = (day = DUE) =>
    skipSchedule.make({ scheduleId: SCHEDULE_ID, day }, copyOf());

  it("skips the day that is shown, also when the stored one is behind", async () => {
    // Paid in November; the app would show January.
    having({
      nextDate: "2026-11-05",
      occurrences: [
        { date: "2026-11-05", paid: true },
        { date: "2026-12-05", paid: false },
        { date: DUE, paid: false },
      ],
    });
    after = storedSchedule({ nextDate: "2027-02-05" });
    expect((await skip()).changed).toBe(true);
    expect(written).toEqual([["skipSchedule", SCHEDULE_ID, DUE]]);
  });

  it("does nothing when the next date is later already", async () => {
    having({ nextDate: "2027-02-05" });
    nextDay = DUE;
    expect((await skip()).changed).toBe(false);
    expect(written).toEqual([]);
  });

  it("doesn't call a day skipped that the schedule never had", async () => {
    having({ nextDate: "2027-02-05" });
    nextDay = "2027-02-05";
    await refused(skip("2027-01-06"), "changed-since", /2027-02-05, not/);
  });

  it("says that the later days can't be told, not that there is none", async () => {
    unknown = true;
    await refused(skip(), "invalid-request", /changed by hand/);
  });

  it("is unconfirmed when the date is still there after", async () => {
    await expect(skip()).rejects.toMatchObject({ code: "write-unconfirmed" });
  });

  it("refuses another day, a paid one, and one with none after it", async () => {
    await refused(skip("2027-02-05"), "changed-since", /2027-01-05, not/);
    nextDay = null;
    await refused(skip(), "invalid-request", /no later day/);
    having({ occurrences: [{ date: DUE, paid: true }] });
    await refused(skip(), "invalid-request", /paid already/);
    having({ completed: true });
    await refused(skip(), "invalid-request", /completed/);
    having({ nextDate: null });
    await refused(skip(), "invalid-request", /no next day/);
  });
});

describe("paying a schedule", () => {
  const PAYMENT: SchedulePayment = {
    id: ID,
    otherId: OTHER,
    scheduleId: SCHEDULE_ID,
    dueDate: DUE,
    date: TODAY,
    amount: -9000,
    categoryId: null,
    notes: null,
    cleared: false,
  };
  const pay = (more: Partial<SchedulePayment> = {}) =>
    paySchedule.make({ ...PAYMENT, ...more }, copyOf());
  const dueOn = (date: string, more: Partial<Schedule> = {}) => {
    having({
      nextDate: date,
      occurrences: [{ date, paid: false }],
      ...more,
    });
  };
  const names = () => written.map((one) => (one as unknown[])[0]);

  it.each([
    ["for a day to come", "2027-01-05", TODAY, {}, true],
    ["the day before, near enough to count", "2026-12-29", TODAY, {}, true],
    ["on the day", TODAY, TODAY, {}, false],
    ["late", "2026-12-20", TODAY, {}, false],
    ["two days early", "2026-12-27", "2026-12-25", {}, false],
    ["three days early", "2026-12-27", "2026-12-24", {}, true],
    [
      "a day early, when it posts by itself",
      "2026-12-27",
      "2026-12-26",
      { postsAutomatically: true },
      true,
    ],
  ] as const)(
    "paid %s, moves the date if a link isn't enough",
    async (_, dueDate, date, more, moves) => {
      dueOn(dueDate, more);
      after = storedSchedule({ ...more, nextDate: "2027-02-05" });
      expect(await pay({ dueDate, date })).toMatchObject({
        changed: true,
        other: null,
      });
      expect(written[0]).toEqual([
        "add",
        [ID],
        { scheduleId: SCHEDULE_ID, notChecked: null },
      ]);
      expect(names()).toEqual(moves ? ["add", "skipSchedule"] : ["add"]);
    },
  );

  it("completes one with no later day", async () => {
    nextDay = null;
    after = storedSchedule({ completed: true });
    await pay();
    expect(names()).toEqual(["add", "completeSchedule"]);
  });

  it("completes nothing when its later days can't be told", async () => {
    unknown = true;
    await refused(pay(), "invalid-request", /changed by hand/);
    // Paid on the day, the date isn't moved, and nothing needs telling.
    dueOn(TODAY);
    expect((await pay({ dueDate: TODAY })).changed).toBe(true);
    expect(names()).toEqual(["add"]);
  });

  it("is unconfirmed when the date wasn't moved", async () => {
    await expect(pay()).rejects.toMatchObject({ code: "write-unconfirmed" });
  });

  it("answers a repeat with the first, and moves nothing again", async () => {
    after = storedSchedule({ nextDate: "2027-02-05" });
    await pay();
    written = [];
    expect(await pay()).toMatchObject({
      changed: false,
      transaction: { id: ID },
    });
    for (const more of [
      { amount: -1 },
      { date: "2026-12-27" },
      { notes: "x" },
      { categoryId: "food" },
      { cleared: true },
    ]) {
      await refused(pay(more), "invalid-request", /key was used/);
    }
    rows.set(ID, { ...(rows.get(ID) as Transaction), schedule: null });
    await refused(pay(), "invalid-request", /key was used/);
    rows.clear();
    deleted = true;
    await refused(pay(), "invalid-request", /deleted since/);
  });

  it("fills in a category from the rules, if asked", async () => {
    after = storedSchedule({ nextDate: "2027-02-05" });
    expect(await pay({ fillFromRules: true })).toMatchObject({
      transaction: { categoryId: "food" },
      rules: { filled: ["category"] },
    });
  });

  it.each([-9000, 9000])(
    "pays a transfer of %d on both sides",
    async (amount) => {
      const expects = { kind: "exact", from: amount, to: amount } as const;
      having({ payeeId: "p3", amount: expects });
      after = storedSchedule({ nextDate: "2027-02-05" });
      const { transaction, other } = await pay({ amount });
      expect(transaction).toMatchObject({ accountId: "checking", amount });
      expect(other).toMatchObject({ accountId: "card", amount: -amount });
    },
  );

  it("refuses what can't be one payment of it", async () => {
    await refused(pay({ amount: 9000 }), "invalid-request", /money out/);
    await refused(pay({ dueDate: "2027-02-05" }), "changed-since", /only the/);
    having({}, { splits: true });
    await refused(pay(), "invalid-request", /divides its payment/);
    having({ accountId: null });
    await refused(pay(), "invalid-request", /no account/);
    having({ accountId: "old" });
    await refused(pay(), "invalid-request", /closed/);
  });
});

describe("creating a schedule", () => {
  const NEW: NewSchedule = {
    id: SCHEDULE_ID,
    name: "Rent",
    accountId: "checking",
    payee: { id: "p1" },
    amount: { kind: "exact", from: -9000, to: -9000 },
    dates: { repeats: monthly("2026-01-05") },
    postsAutomatically: false,
  };
  const create = (more: Partial<NewSchedule> = {}) =>
    createSchedule.make({ ...NEW, ...more }, copyOf());
  beforeEach(() => {
    stored = null;
  });

  it("creates it once", async () => {
    expect((await create()).changed).toBe(true);
    expect(written).toEqual([["createSchedule", NEW, "p1"]]);
    written = [];
    expect((await create()).changed).toBe(false);
    for (const more of [
      { name: "Rent 2" },
      { accountId: "card" },
      { payee: { id: "p2" } },
      { postsAutomatically: true },
      { dates: { once: DUE } },
    ]) {
      await refused(create(more), "invalid-request", /key was used/);
    }
  });

  it("is unconfirmed when it isn't what was asked after", async () => {
    after = storedSchedule({ name: "Other" });
    await expect(create()).rejects.toMatchObject({ code: "write-unconfirmed" });
  });

  it("refuses what Actual would take, or fail at", async () => {
    await refused(create({ name: "gym" }), "invalid-request", /has that name/);
    await refused(create({ name: " Rent" }), "invalid-request", /spaces/);
    await refused(create({ name: "a\nb" }), "invalid-request", /one line/);
    await refused(create({ accountId: "old" }), "invalid-request", /closed/);
    await refused(create({ payee: { id: "nobody" } }), "not-found", /payee/);
    await refused(create({ id: "x" }), "invalid-request", /UUID/);
    await refused(
      create({ payee: { id: "p3" }, accountId: "card" }),
      "invalid-request",
      /two different/,
    );
    deleted = true;
    await refused(create(), "invalid-request", /deleted since/);
  });
});

it("takes nothing malformed from another process", () => {
  const amount = { kind: "exact", from: -1, to: -1 };
  const dates = { repeats: monthly(DUE) };
  const update = {
    scheduleId: "s",
    current: { amount, dates },
    to: { amount },
  };
  expect(updateSchedule.parse(update)).toEqual(update);
  const odd = { repeats: { ...monthly(DUE), on: [{ day: "day" }] } };
  for (const value of [
    null,
    { ...update, to: { dates: odd } },
    { ...update, to: { amount: { kind: "about" } } },
    { ...update, current: { amount } },
  ]) {
    expect(updateSchedule.parse(value)).toBe(MALFORMED);
  }
  for (const kind of [setSchedule, skipSchedule, paySchedule, createSchedule]) {
    expect(kind.parse({})).toBe(MALFORMED);
    expect(kind.parse(undefined)).toBe(MALFORMED);
  }
});
