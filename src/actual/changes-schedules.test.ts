// The changes of schedules over a fake library: the exact messages it is
// sent, and that nothing is delivered when one fails. That Actual does what
// they ask is tested end to end (test/e2e/writes-user-q.test.ts).

import type * as api from "@actual-app/api";
import { beforeEach, expect, it, vi } from "vitest";
import { ACCOUNTS, GROUPS, PAYEES } from "../testing/budget.js";
import { monthly, SCHEDULE_ID, storedSchedule } from "../testing/schedules.js";
import { createChanges } from "./changes.js";
import type { StoredSchedule } from "./schedule-rules.js";
import type { NewSchedule, Payee } from "./types.js";

type Library = Awaited<ReturnType<typeof api.init>>;

const { reads } = vi.hoisted(() => ({
  reads: {
    /** What each read of the schedule finds, in order. */
    schedules: [] as unknown[],
    /** What each read of its stored next date finds; the last one stays. */
    nextDates: [] as (string | null)[],
    laterDay: null as string | null,
    /** The payees made so far. */
    made: [] as Payee[],
  },
}));
vi.mock("./schedules.js", () => ({
  readSchedule: async () => reads.schedules.shift() ?? null,
  readScheduleRefs: async () => [],
  scheduleWasDeleted: async () => false,
  nextDayOf: async () => reads.laterDay,
  readStoredNextDate: async () =>
    reads.nextDates.length > 1 ? reads.nextDates.shift() : reads.nextDates[0],
}));
vi.mock("./categories.js", () => ({
  readCategoryGroups: async () => GROUPS,
  readPayees: async () => [...PAYEES, ...reads.made],
}));
vi.mock("@actual-app/api", () => ({
  getPreferences: async () => ({ defaultCurrencyCode: "USD" }),
  getAccounts: async () =>
    ACCOUNTS.map(({ id, offBudget, closed }) => ({
      id,
      offbudget: offBudget,
      closed,
    })),
}));

const NOW = Date.UTC(2026, 11, 28, 12);
const RENT = { kind: "exact", from: -9000, to: -9000 } as const;
const DEARER = { kind: "exact", from: -9500, to: -9500 } as const;

function setup(...schedules: (StoredSchedule | null)[]) {
  reads.schedules = schedules;
  const sent: unknown[] = [];
  const deliver = vi.fn(async () => undefined);
  const library = {
    send: async (name: string, args: unknown) => {
      sent.push([name, args]);
      if (name !== "payee-create") return undefined;
      const made = { id: "made-payee", name: "Film Club" };
      reads.made = [{ ...made, transferAccountId: null }];
      return made.id;
    },
  } as unknown as Library;
  return { changes: createChanges(library, deliver, () => NOW), sent, deliver };
}

beforeEach(() => {
  reads.nextDates = [];
  reads.made = [];
  reads.laterDay = "2027-02-05";
});

const updating = (to: object) => ({
  scheduleId: SCHEDULE_ID,
  current: { amount: RENT, dates: { repeats: monthly("2026-01-05") } },
  to,
});

it("replaces the one condition that changes, and no other", async () => {
  const { changes, sent, deliver } = setup(
    storedSchedule(),
    storedSchedule({ amount: DEARER }),
  );
  await changes.updateSchedule(updating({ amount: DEARER }));
  expect(sent).toEqual([
    [
      "schedule/update",
      {
        schedule: { id: SCHEDULE_ID },
        conditions: [{ field: "amount", op: "is", value: -9500 }],
      },
    ],
  ]);
  expect(deliver).toHaveBeenCalledOnce();
});

it.each([
  [true, "is"],
  [false, "isapprox"],
])("keeps whether its day is exact: %s", async (exactDay, op) => {
  const recurrence = monthly("2027-01-10");
  const { changes, sent } = setup(
    storedSchedule({}, { exactDay }),
    storedSchedule({ recurrence }, { exactDay }),
  );
  await changes.updateSchedule(updating({ dates: { repeats: recurrence } }));
  expect(sent).toMatchObject([
    ["schedule/update", { conditions: [{ field: "date", op }] }],
  ]);
});

const skipping = { scheduleId: SCHEDULE_ID, day: "2027-01-05" };
const SKIP = ["schedule/skip-next-date", { id: SCHEDULE_ID }];

it("moves a date left behind on until it is past the day skipped", async () => {
  // The app would show January; the copy still has November.
  reads.nextDates = ["2026-11-05", "2026-12-05", "2027-01-05", "2027-02-05"];
  const { changes, sent, deliver } = setup(
    storedSchedule({
      nextDate: "2026-11-05",
      occurrences: [
        { date: "2026-11-05", paid: true },
        { date: "2026-12-05", paid: true },
        { date: "2027-01-05", paid: false },
      ],
    }),
    storedSchedule({ nextDate: "2027-02-05" }),
  );
  expect((await changes.skipSchedule(skipping)).changed).toBe(true);
  expect(sent).toEqual([SKIP, SKIP, SKIP]);
  expect(deliver).toHaveBeenCalledOnce();
});

it("sends nothing when Actual doesn't move the date", async () => {
  reads.nextDates = ["2027-01-05"];
  const { changes, sent, deliver } = setup(storedSchedule());
  await expect(changes.skipSchedule(skipping)).rejects.toMatchObject({
    code: "actual-error",
  });
  expect(sent).toEqual([SKIP]);
  expect(deliver).not.toHaveBeenCalled();
});

it("gives up on a date too far behind, and sends nothing", async () => {
  // Another day each time, and never past the one to skip.
  let day = 0;
  reads.nextDates = Array.from({ length: 1000 }, () => {
    day += 1;
    return `1990-01-01#${String(day)}`;
  });
  const { changes, deliver } = setup(storedSchedule());
  await expect(changes.skipSchedule(skipping)).rejects.toMatchObject({
    code: "invalid-request",
    reason: expect.stringMatching(/too far behind/),
  });
  expect(deliver).not.toHaveBeenCalled();
});

it("creates one with the four conditions Actual's API gives it, its payee first", async () => {
  const asked: NewSchedule = {
    id: SCHEDULE_ID,
    name: "Rent",
    accountId: "checking",
    payee: { newName: "Film Club" },
    amount: { kind: "range", from: -200, to: -100 },
    dates: { once: "2027-01-05" },
    postsAutomatically: true,
  };
  const { changes, sent } = setup(
    null,
    storedSchedule({
      payeeId: "made-payee",
      amount: asked.amount,
      recurrence: null,
      postsAutomatically: true,
    }),
  );
  expect((await changes.createSchedule(asked)).changed).toBe(true);
  expect(sent).toEqual([
    ["payee-create", { name: "Film Club" }],
    [
      "schedule/create",
      {
        schedule: { id: SCHEDULE_ID, name: "Rent", posts_transaction: true },
        conditions: [
          { field: "payee", op: "is", value: "made-payee" },
          { field: "account", op: "is", value: "checking" },
          { field: "date", op: "isapprox", value: "2027-01-05" },
          {
            field: "amount",
            op: "isbetween",
            value: { num1: -200, num2: -100 },
          },
        ],
      },
    ],
  ]);
});
