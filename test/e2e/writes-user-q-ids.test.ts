// Schedules whose ids Actual wouldn't make, though it takes them: its handlers
// ask for a schedule by its id in Actual's query language, where one that
// starts with `$` is a field, true of every schedule. So each tool that has
// Actual change or work out such a schedule refuses before anything is sent.
// User Q's third budget is this file's alone.

import * as api from "@actual-app/api";
import { afterAll, beforeAll, expect, it } from "vitest";
import type { ListSchedulesOutput } from "../../src/tools/list-schedules.js";
import { today } from "../seed/apply.js";
import { context } from "./helpers.js";
import { inActual } from "./in-actual.js";
import { type Writer, writer } from "./writes.js";

const { userQIds } = context();
const MONTH = "2026-11";
const WHY = /can't tell that schedule from others by its id/;
const UNWORKED = expect.stringMatching(/can't work them out/);
/** By name, the id each is made with. */
const ODD = { Fields: "$id", Parameters: ":id", Quoted: "x' OR '1'='1" };
const NAMES = Object.keys(ODD);

type Args = Record<string, unknown>;
interface Automations {
  readonly categories: readonly {
    readonly problem: string | null;
    readonly wouldBudget: unknown;
    readonly automations: readonly { readonly id: string }[];
  }[];
}

const idOf = (key: string) => userQIds.categoryIds[key] as string;
const covering = (scheduleId: string) => ({
  type: "schedule",
  directive: "template",
  priority: 1,
  name: "Fields",
  scheduleId,
});

let q: Writer;
beforeAll(async () => {
  await inActual(
    userQIds,
    async (library) => {
      const [payee] = await api.getPayees();
      for (const [name, id] of Object.entries(ODD)) {
        await library.send("schedule/create", {
          schedule: { id, name, posts_transaction: false },
          conditions: [
            { field: "payee", op: "is", value: payee?.id },
            {
              field: "account",
              op: "is",
              value: userQIds.accountIds.checking,
            },
            {
              field: "date",
              op: "isapprox",
              value: {
                frequency: "monthly",
                start: "2031-01-10",
                endMode: "never",
              },
            },
            { field: "amount", op: "is", value: -1000 },
          ] as never,
        });
      }
      await library.send("budget/set-category-automations", {
        categoriesWithTemplates: [
          { id: idOf("fun"), templates: [covering("$id")] as never },
        ],
        source: "ui",
      });
    },
    { asleep: true },
  );
  q = await writer(userQIds);
});
afterAll(async () => {
  await q?.server.close();
});

const schedules = async () =>
  (
    await q.call<ListSchedulesOutput>("list_schedules", {
      includeCompleted: true,
    })
  ).schedules;

/** Refused for the schedule's id, with every schedule and row as it was. */
async function refuses(tool: string, args: Args): Promise<void> {
  const before = await q.messages();
  const was = [await schedules(), await q.rows({ limit: 100 })];
  expect(await q.refused(tool, args)).toMatch(WHY);
  expect(await q.messages()).toBe(before);
  expect([await schedules(), await q.rows({ limit: 100 })]).toEqual(was);
}

it.each(NAMES)("isn't changed, moved on or paid: %s", async (schedule) => {
  await refuses("update_schedule", {
    schedule,
    current: {
      amount: { kind: "exact", amount: "-10.00" },
      dates: {
        repeats: (await schedules()).find(({ name }) => name === schedule)
          ?.repeats,
      },
    },
    changes: { amount: { kind: "exact", amount: "-77.00" } },
  });
  await refuses("update_schedule_next_date", {
    schedule,
    skipDate: "2031-01-10",
  });
  await refuses("create_schedule_payment", {
    schedule,
    dueDate: "2031-01-10",
    date: today(),
    requestKey: `q-ids-${schedule}`,
  });
});

it.each(NAMES)("is still linked, which only names it: %s", async (schedule) => {
  const was = await schedules();
  const [row] = await q.rows({ start: "2026-11-05", end: "2026-11-05" });
  const link = (to: string | null, currentSchedule: string | null) =>
    q.call("update_transaction_schedule", {
      transactionId: row?.id,
      schedule: to,
      currentSchedule,
    });
  expect(await link(schedule, null)).toMatchObject({
    changed: true,
    transaction: { schedule: { name: schedule } },
  });
  expect(await link(null, schedule)).toMatchObject({ transaction: row });
  expect(await schedules()).toEqual(was);
});

it.each(NAMES)("isn't covered by a new automation: %s", async (schedule) => {
  await refuses("create_budget_automation", {
    category: "Home",
    automation: { kind: "cover-schedule", schedule },
    currentAutomations: [],
  });
});

it("isn't worked out nor applied for one that covers it, which can be deleted", async () => {
  const list = async () =>
    (
      await q.call<Automations>("list_budget_automations", {
        month: MONTH,
        categories: "Fun",
      })
    ).categories[0];
  const listed = await list();
  expect(listed).toMatchObject({
    problem: UNWORKED,
    wouldBudget: null,
  });
  const before = await q.messages();
  expect(
    await q.refused("apply_budget_automations", {
      month: MONTH,
      categories: [{ category: "Fun", currentAmount: "0", newAmount: "10" }],
    }),
  ).toMatch(/that Actual can't work out/);
  expect(await q.messages()).toBe(before);
  const [one] = listed?.automations ?? [];
  await q.call("delete_budget_automation", {
    category: "Fun",
    automation: one?.id,
    currentAutomations: [one?.id],
  });
  expect((await list())?.automations ?? []).toEqual([]);
});

it("isn't worked out for a line of the notes that names it", async () => {
  await inActual(
    userQIds,
    (library) =>
      library.send("notes-save", {
        id: idOf("home"),
        note: "#template schedule Fields",
      }),
    { asleep: true },
  );
  const { categories } = await q.call<Automations>("list_budget_automations", {
    month: MONTH,
    categories: "Home",
  });
  expect(categories).toMatchObject([{ problem: UNWORKED, wouldBudget: null }]);
});
