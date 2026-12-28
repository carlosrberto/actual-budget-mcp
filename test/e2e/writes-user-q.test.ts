// What is done with schedules, against the real Actual (decision 0040).
// User Q's budget is this file's alone: a schedule in it is due today and
// posts by itself, which nothing here may cause.

import { rm } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as sleep } from "node:timers/promises";
import * as api from "@actual-app/api";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { deliverChange } from "../../src/actual/deliver-change.js";
import { ENV } from "../../src/config.js";
import type { ListSchedulesOutput } from "../../src/tools/list-schedules.js";
import type { ScheduleLine } from "../../src/tools/schedule-line.js";
import { startHoldProxy } from "../harness/hold-proxy.js";
import { today } from "../seed/apply.js";
import { USER_Q_DUE } from "../seed/user-q.js";
import { context, entries, tempRoot } from "./helpers.js";
import { inActual } from "./in-actual.js";
import { loggedText, logLines } from "./mcp.js";
import { cutShort, type Row, type Writer, writer } from "./writes.js";

type Library = Awaited<ReturnType<typeof api.init>>;

const { userQ, serverUrl } = context();

let q: Writer;
beforeAll(async () => {
  q = await writer(userQ);
});
afterAll(async () => {
  await q?.server.close();
});

type Args = Record<string, unknown>;
interface Linked {
  readonly changed: boolean;
  readonly previousSchedule: { readonly name: string } | null;
  readonly transaction: Row;
  readonly schedule: ScheduleLine | null;
  readonly paysNextDate: boolean | null;
}
interface Rescheduled {
  readonly changed: boolean;
  readonly previous: ScheduleLine;
  readonly schedule: ScheduleLine;
}
interface Paid {
  readonly created: boolean;
  readonly transaction: Row;
  readonly otherSide?: Row;
  readonly schedule: ScheduleLine;
  readonly filledByRules?: readonly string[];
}

/** Runs `use`, and checks that Actual's server got nothing from it. */
async function leavingNoTrace<T>(use: () => Promise<T>): Promise<T> {
  const before = await q.messages();
  const answer = await use();
  expect(await q.messages()).toBe(before);
  return answer;
}

/** Each refused, for that reason, with nothing sent. */
const refuses = (tool: string, cases: readonly [Args, RegExp][]) =>
  leavingNoTrace(async () => {
    for (const [args, said] of cases) {
      expect(await q.refused(tool, args)).toMatch(said);
    }
  });

async function line(name: string): Promise<ScheduleLine> {
  const { schedules } = await q.call<ListSchedulesOutput>("list_schedules", {
    includeCompleted: true,
  });
  const found = schedules.find((schedule) => schedule.name === name);
  if (found === undefined) throw new Error(`No schedule ${name}`);
  return found;
}

/** What it has, as `current` takes it. */
const currentOf = ({ amount, repeats, nextDate }: ScheduleLine) => {
  const units = (cents = 0) => (cents / 100).toFixed(2);
  return {
    amount:
      amount === null
        ? null
        : amount.kind === "range"
          ? {
              kind: "range",
              from: units(amount.from?.cents),
              to: units(amount.to?.cents),
            }
          : { kind: amount.kind, amount: units(amount.expected.cents) },
    dates: repeats === null ? { once: nextDate } : { repeats },
  };
};

/** The conditions of a schedule's rule, read and changed as in the app. */
function ruleOf(scheduleId: string) {
  const find = async () => {
    const rule = (await api.getRules()).find((it) =>
      it.actions.some((action) => action.value === scheduleId),
    );
    if (rule === undefined) throw new Error("No rule");
    return rule;
  };
  return {
    edited: (edit: (conditions: Args[]) => Args[]) =>
      inActual(
        userQ,
        async () => {
          const rule = await find();
          await api.updateRule({
            ...rule,
            conditions: edit(rule.conditions as never),
          } as never);
        },
        { asleep: true },
      ),
    conditions: () =>
      inActual(
        userQ,
        async () => (await find()).conditions as unknown as Args[],
        { asleep: true },
      ),
  };
}

const exact = (amount: string) => ({ kind: "exact", amount });

describe("Actual's schedule service, once a schedule that posts by itself is changed", () => {
  /** The changes a copy holds, sent or not: which tables each is of. */
  async function changesIn(dataDir: string): Promise<string[]> {
    for (const name of await entries(dataDir)) {
      try {
        const file = join(dataDir, name, "db.sqlite");
        const db = new DatabaseSync(file, { readOnly: true });
        const rows = db.prepare("SELECT dataset FROM messages_crdt").all();
        db.close();
        return rows.map(({ dataset }) => String(dataset));
      } catch {
        // Not the budget's directory.
      }
    }
    throw new Error("no budget in the copy");
  }

  /**
   * Sets Insurance's amount in a copy opened as src/actual/local.ts does (the
   * service asleep, no session left), then lets `send` send it. Answers what
   * was made in the copy before and after that, and what was posted.
   */
  async function sentBy(
    amount: number,
    send: (library: Library) => Promise<unknown>,
  ) {
    const dataDir = await tempRoot();
    try {
      const library = await api.init({
        serverURL: serverUrl,
        sessionToken: userQ.apiKey,
        dataDir,
        verbose: false,
      });
      let opening = true;
      library.on("sync", (event: { type?: unknown }) => {
        if (!opening || event?.type !== "start") return;
        void library.send("save-prefs", { lastScheduleRun: today() });
      });
      await api.downloadBudget(userQ.syncId);
      opening = false;
      await library.send("subscribe-set-token", { token: "" });
      const lastRun = async () =>
        ((await library.send("load-prefs")) as { lastScheduleRun?: string })
          .lastScheduleRun;
      const asleep = await lastRun();
      const opened = await changesIn(dataDir);
      const { data } = (await api.aqlQuery(
        api.q("schedules").filter({ name: "Insurance" }).select("id"),
      )) as { data: { id: string }[] };
      await library.send("schedule/update", {
        schedule: { id: data[0]?.id },
        conditions: [{ op: "is", field: "amount", value: amount }],
      } as never);
      const woken = await lastRun();
      const made = (await changesIn(dataDir)).slice(opened.length);
      await send(library);
      // The service runs beside the sync that woke it: give it its time.
      await sleep(500);
      const after = (await changesIn(dataDir)).slice(opened.length);
      await library.send("close-budget");
      return { asleep, woken, made, after };
    } finally {
      await rm(dataDir, { recursive: true, force: true });
    }
  }

  it("runs at the next sync, and posts what is due", async () => {
    const { asleep, woken, made, after } = await sentBy(
      -5100,
      async (library) => {
        await library.send("subscribe-set-token", { token: userQ.apiKey });
        await api.sync();
        await library.send("subscribe-set-token", { token: "" });
      },
    );
    expect([asleep, woken]).toEqual([today(), undefined]);
    expect(made).not.toContain("transactions");
    expect(after).toContain("transactions");
  });

  it("stays asleep when this server sends the change, which leaves alone", async () => {
    const before = await q.messages();
    const { woken, made, after } = await sentBy(-5000, (library) =>
      deliverChange(library, userQ.apiKey, () => undefined),
    );
    expect(woken).toBeUndefined();
    expect(after).toEqual(made);
    // The rule alone: keeping the service asleep is no change of the budget.
    expect(new Set(made)).toEqual(new Set(["rules"]));
    expect(await q.messages()).toBe(before + made.length);
  });
});

describe("update_transaction_schedule", () => {
  const link = (row: Row, schedule: string | null, current: string | null) =>
    q.call<Linked>("update_transaction_schedule", {
      transactionId: row.split?.id ?? row.id,
      schedule,
      currentSchedule: current,
    });
  const on = async (day: string) => {
    const [row] = await q.rows({ start: day, end: day, account: "Checking" });
    if (row === undefined) throw new Error(`Nothing on ${day}`);
    return row;
  };

  it("links an old payment, without touching the next date, and unlinks it", async () => {
    const rent = await on("2026-11-05");
    expect(rent).not.toHaveProperty("schedule");
    const { nextDate, id } = await line("Rent");
    const linked = await link(rent, "Rent", null);
    expect(linked).toMatchObject({
      changed: true,
      previousSchedule: null,
      transaction: { ...rent, schedule: { id, name: "Rent" } },
      schedule: { nextDate, amount: { expected: { cents: -90000 } } },
      paysNextDate: false,
    });
    expect(await on("2026-11-05")).toEqual(linked.transaction);
    // A repeat says the same of it, and sends nothing.
    expect(await leavingNoTrace(() => link(rent, "Rent", null))).toEqual({
      ...linked,
      changed: false,
      previousSchedule: { id, name: "Rent" },
    });
    await refuses("update_transaction_schedule", [
      [
        { transactionId: rent.id, schedule: "Power", currentSchedule: null },
        /changed-since/,
      ],
      [
        { transactionId: rent.id, schedule: "Nothing", currentSchedule: null },
        /not-found/,
      ],
    ]);
    expect(await link(rent, null, "Rent")).toMatchObject({
      changed: true,
      previousSchedule: { name: "Rent" },
      transaction: rent,
      schedule: null,
      paysNextDate: null,
    });
  });

  it("links both sides of a transfer, from either", async () => {
    const day = { start: "2026-11-06", end: "2026-11-06" };
    const sides = async () =>
      (await q.rows(day)).map((row) => row.schedule?.name ?? null);
    const [side] = await q.rows({ ...day, account: "Savings" });
    if (side === undefined) throw new Error("No transfer");
    await link(side, "To savings", null);
    expect(await sides()).toEqual(["To savings", "To savings"]);
    await link(await on("2026-11-06"), null, "To savings");
    expect(await sides()).toEqual([null, null]);
  });

  it("links the whole of a split, which its parts say", async () => {
    const part = await on("2026-11-07");
    await refuses("update_transaction_schedule", [
      [
        { transactionId: part.id, schedule: "Power", currentSchedule: null },
        /part of a split/,
      ],
    ]);
    await link(part, "Power", null);
    const parts = await q.rows({ start: "2026-11-07", end: "2026-11-07" });
    expect(parts.map((row) => row.schedule?.name)).toEqual(["Power", "Power"]);
  });

  it("refuses a starting balance and a closed account's", async () => {
    const [start] = await q.rows({ end: "2026-10-01", account: "Checking" });
    const [old] = await q.rows({ start: "2026-10-02", account: "Old Account" });
    await refuses(
      "update_transaction_schedule",
      (
        [
          [start, /starting balance/],
          [old, /closed/],
        ] as const
      ).map(([row, said]) => [
        { transactionId: row?.id, schedule: "Rent", currentSchedule: null },
        said,
      ]),
    );
  });
});

describe("update_schedule", () => {
  const change = async (name: string, changes: Args, current?: Args) => {
    const args = {
      schedule: name,
      current: current ?? currentOf(await line(name)),
      changes,
    };
    return { args, answer: await q.call<Rescheduled>("update_schedule", args) };
  };

  it("changes the amount of one that posts by itself, and nothing is posted", async () => {
    const before = await line("Insurance");
    const { args, answer } = await change("Insurance", {
      amount: exact("-55"),
    });
    expect(answer.changed).toBe(true);
    expect(answer.previous).toMatchObject({ amount: before.amount });
    expect(answer.schedule).toMatchObject({
      nextDate: before.nextDate,
      amount: { kind: "exact", expected: { cents: -5500 } },
      postsAutomatically: true,
    });
    const again = await leavingNoTrace(() =>
      q.call<Rescheduled>("update_schedule", args),
    );
    expect(again).toMatchObject({ changed: false, schedule: answer.schedule });
  });

  it("goes between an amount, about as much, and a range", async () => {
    const range = { kind: "range", from: "-60", to: "-40" };
    const { answer } = await change("Water", { amount: range });
    expect(answer.schedule.amount).toMatchObject({
      kind: "range",
      from: { cents: -6000 },
      to: { cents: -4000 },
    });
    const about = { kind: "approximate", amount: "-50" };
    expect((await change("Water", { amount: about })).answer).toMatchObject({
      schedule: { amount: { kind: "approximate" } },
    });
  });

  it("takes every kind of repetition, and reads it back as said", async () => {
    const repeats = {
      interval: 1,
      on: [],
      start: "2031-03-01",
      endDate: null,
      endsAfter: null,
      weekends: "kept",
    };
    const cases = [
      [{ frequency: "daily", interval: 10 }, "2031-03-01"],
      // A Saturday, moved to the Friday before, or the Monday after.
      [{ frequency: "weekly", weekends: "moved-before" }, "2031-02-28"],
      [{ frequency: "weekly", weekends: "moved-after" }, "2031-03-03"],
      [{ frequency: "yearly", endsAfter: 3 }, "2031-03-01"],
      [{ frequency: "monthly", on: [{ day: "day", nth: -1 }] }, "2031-03-31"],
      [
        {
          frequency: "monthly",
          on: [{ day: "FR", nth: 2 }],
          endDate: "2032-01-01",
        },
        "2031-03-14",
      ],
    ] as const;
    for (const [some, nextDate] of cases) {
      const wanted = { ...repeats, ...some };
      const { answer } = await change("Water", { dates: { repeats: wanted } });
      expect(answer.schedule).toMatchObject({ repeats: wanted, nextDate });
    }
    const { answer } = await change("Water", { dates: { once: "2031-06-01" } });
    expect(answer.schedule).toMatchObject({
      repeats: null,
      nextDate: "2031-06-01",
    });
  });

  it("refuses what Actual would take without a word", async () => {
    const schedule = "Rent";
    const current = currentOf(await line(schedule));
    const dates = (repeats: Args) => ({
      schedule,
      current,
      changes: {
        dates: {
          repeats: { frequency: "monthly", start: "2031-01-05", ...repeats },
        },
      },
    });
    const amount = (changes: Args, now: Args = current) => ({
      schedule,
      current: now,
      changes: { amount: changes },
    });
    await refuses("update_schedule", [
      [amount(exact("900")), /money out/],
      [amount(exact("0")), /can't be 0/],
      [amount({ kind: "range", from: "-5", to: "5" }), /range across it/],
      [
        amount(exact("-1"), { ...current, amount: exact("-1.23") }),
        /changed-since/,
      ],
      [dates({ start: "2020-01-01", endDate: "2020-06-01" }), /no day from/],
      [dates({ start: "2026-02-28", interval: 0 }), /interval/],
      [dates({ start: "2028-02-30" }), /day/],
      [dates({ on: [{ day: "XX", nth: 1 }] }), /weekday/],
      [dates({ start: "2060-01-01" }), /ten years/],
      // The 30th every twelve months from a February, by its chosen day.
      [
        dates({
          start: "2027-02-01",
          interval: 12,
          on: [{ day: "day", nth: 30 }],
        }),
        /finds no day/,
      ],
      [
        { schedule, current, changes: { dates: { once: "2020-01-01" } } },
        /no day from/,
      ],
      [
        {
          schedule: "Finished",
          current: currentOf(await line("Finished")),
          changes: { amount: exact("-9") },
        },
        /completed/,
      ],
    ]);
  });

  it("keeps what the person wrote in the rule, and refuses what it can't replace", async () => {
    const { edited, conditions } = ruleOf((await line("Power")).id);
    await edited((all) => [
      { field: "notes", op: "contains", value: "meter" },
      ...all,
    ]);
    const { answer } = await change("Power", {
      amount: { kind: "approximate", amount: "-70" },
    });
    expect(answer.schedule.amount?.expected.cents).toBe(-7000);
    const now = await conditions();
    expect(now.map(({ field }) => field)).toEqual([
      "notes",
      "payee",
      "account",
      "date",
      "amount",
    ]);

    await edited((all) =>
      all.map((one) =>
        one.field === "amount" ? { ...one, op: "lt", value: -1 } : one,
      ),
    );
    await refuses("update_schedule", [
      [
        {
          schedule: "Power",
          current: { ...currentOf(await line("Power")), amount: null },
          changes: { amount: exact("-70") },
        },
        /changed by hand/,
      ],
    ]);
  });
});

describe("update_schedule_next_date", () => {
  const skip = (schedule: string, skipDate: string) =>
    q.call<Rescheduled>("update_schedule_next_date", { schedule, skipDate });

  it("skips the day named, once, and a changed amount keeps it skipped", async () => {
    const first = await skip("Rent", "2031-01-05");
    expect(first).toMatchObject({
      changed: true,
      schedule: { nextDate: "2031-02-05" },
    });
    expect(await leavingNoTrace(() => skip("Rent", "2031-01-05"))).toEqual({
      ...first,
      changed: false,
    });
    const change = (changes: Args, schedule: ScheduleLine) =>
      q.call<Rescheduled>("update_schedule", {
        schedule: "Rent",
        current: currentOf(schedule),
        changes,
      });
    const dearer = await change({ amount: exact("-950") }, first.schedule);
    expect(dearer.schedule.nextDate).toBe("2031-02-05");
    // New dates work it out again.
    const repeats = { frequency: "monthly", start: "2031-01-06" };
    const moved = await change({ dates: { repeats } }, dearer.schedule);
    expect(moved.schedule.nextDate).toBe("2031-01-06");
  });

  it("refuses another day, a payment made once and one that is over", () =>
    refuses("update_schedule_next_date", [
      [
        { schedule: "Rent", skipDate: "2031-03-06" },
        /changed-since.*2031-01-06/,
      ],
      [{ schedule: "Rent", skipDate: "2030-12-31" }, /changed-since/],
      [{ schedule: "Car tax", skipDate: "2031-02-10" }, /no later day/],
      [{ schedule: "Finished", skipDate: "2031-01-01" }, /completed/],
    ]));
});

describe("create_schedule_payment", () => {
  const paying = (schedule: string, dueDate: string, more: Args = {}) => ({
    schedule,
    dueDate,
    date: today(),
    requestKey: `q-pay-${schedule}`,
    ...more,
  });

  it("adds the payment and moves the date, both once, though the answer is lost", async () => {
    const proxy = await startHoldProxy(serverUrl);
    const held = await writer(userQ, { [ENV.serverUrl]: proxy.url });
    try {
      const args = paying("Rent", "2031-01-06", { category: "Home" });
      const tool = "create_schedule_payment";
      const lose = () => proxy.releaseLosingAnswer();
      expect(await cutShort(held, proxy, tool, args, lose)).toContain(
        "write-unconfirmed",
      );
      const again = await leavingNoTrace(() => q.call<Paid>(tool, args));
      expect(again).toMatchObject({
        created: false,
        transaction: {
          date: today(),
          amount: { cents: -95000 },
          payee: "Landlord",
          category: "Home",
          schedule: { name: "Rent" },
        },
        schedule: { nextDate: "2031-02-06" },
      });
      const rows = await q.rows({ start: today(), payee: "Landlord" });
      expect(rows).toEqual([again.transaction]);
      await refuses(tool, [
        [{ ...args, notes: "another" }, /key was used/],
        [{ ...args, requestKey: "q-pay-other" }, /changed-since/],
      ]);
    } finally {
      await held.server.close();
      await proxy.close();
    }
  });

  it("pays a transfer on both sides", async () => {
    const paid = await q.call<Paid>(
      "create_schedule_payment",
      paying("To savings", "2031-01-06"),
    );
    expect(paid).toMatchObject({
      created: true,
      transaction: {
        account: "Checking",
        amount: { cents: -7000 },
        schedule: { name: "To savings" },
      },
      otherSide: {
        account: "Savings",
        amount: { cents: 7000 },
        schedule: { name: "To savings" },
      },
      schedule: { nextDate: "2031-02-06" },
    });
  });

  it("completes one whose last day is paid early", async () => {
    const paid = await q.call<Paid>(
      "create_schedule_payment",
      paying("Car tax", "2031-02-10"),
    );
    expect(paid.schedule.status).toBe("completed");
  });

  it("refuses what isn't the next payment, or can't be told", async () => {
    await refuses("create_schedule_payment", [
      [paying("Finished", "2031-01-01"), /completed/],
      [paying("Insurance", "2031-01-15", { amount: "55" }), /money out/],
      [
        paying("Insurance", "2031-01-15", { date: "2027-12-01" }),
        /to come|year/,
      ],
      [paying("Insurance", "2031-02-15"), /only the next one/],
      [paying("Power", "2031-01-20"), /say what was paid/],
    ]);
    const twin = {
      account: "Checking",
      date: today(),
      amount: "55",
      direction: "out",
      requestKey: "q-twin-payment",
    };
    await q.call("create_transaction", twin);
    await refuses("create_schedule_payment", [
      [paying("Insurance", "2031-01-15"), /possible-duplicate/],
    ]);
  });
});

it("answers the first payment to its key, though asked for another day", async () => {
  const args = {
    schedule: "Rent",
    dueDate: "2031-02-06",
    date: today(),
    category: "Home",
    requestKey: "q-pay-Rent",
  };
  const again = await leavingNoTrace(() =>
    q.call<Paid>("create_schedule_payment", args),
  );
  expect(again).toMatchObject({
    created: false,
    schedule: { nextDate: "2031-02-06" },
  });
});

describe("a rule with a second date condition, added in Actual", () => {
  const START = "2031-04-01";
  const SINCE = { field: "date", op: "gte", value: "2020-01-01" };
  const planned = async (name: string) => {
    const { schedule } = await q.call<{ schedule: ScheduleLine }>(
      "create_schedule",
      {
        name,
        account: "Checking",
        newPayee: `Payee of ${name}`,
        amount: exact("-31"),
        dates: { repeats: { frequency: "weekly", start: START } },
        requestKey: `q-plan-${name}`,
      },
    );
    return schedule.id;
  };
  const paying = (schedule: string) => ({
    schedule,
    dueDate: START,
    date: today(),
    allowDuplicate: true,
    requestKey: `q-early-${schedule}`,
  });

  it.each([
    ["before", (all: Args[]) => [SINCE, ...all]],
    ["after", (all: Args[]) => [...all, SINCE]],
  ])("%s its own: it is moved on, and not completed", async (where, edit) => {
    const name = `Class ${where}`;
    await ruleOf(await planned(name)).edited(edit);
    const paid = await q.call<Paid>("create_schedule_payment", paying(name));
    expect(paid.schedule).toMatchObject({ nextDate: "2031-04-08" });
    expect(paid.schedule.status).not.toBe("completed");
    const skipped = await q.call<Rescheduled>("update_schedule_next_date", {
      schedule: name,
      skipDate: "2031-04-08",
    });
    expect(skipped.schedule.nextDate).toBe("2031-04-15");
  });

  it("is neither paid early nor skipped when its days can't be told", async () => {
    const { edited } = ruleOf(await planned("Class unknown"));
    await edited((all) =>
      all.map((one) =>
        one.field === "date" ? { ...one, op: "gte", value: START } : one,
      ),
    );
    const said = /changed by hand/;
    await refuses("create_schedule_payment", [[paying("Class unknown"), said]]);
    await refuses("update_schedule_next_date", [
      [{ schedule: "Class unknown", skipDate: START }, said],
    ]);
    expect((await line("Class unknown")).status).not.toBe("completed");
  });
});

describe("create_schedule", () => {
  const STREAMING = {
    name: "Streaming",
    account: "Checking",
    newPayee: "Film Club",
    amount: exact("-12"),
    dates: { once: today() },
    requestKey: "q-streaming",
  };

  it("creates one, once, which a payment that fits it is then linked to", async () => {
    type Made = { created: boolean; schedule: ScheduleLine };
    const made = await q.call<Made>("create_schedule", STREAMING);
    expect(made).toMatchObject({
      created: true,
      schedule: {
        name: "Streaming",
        status: "due",
        nextDate: today(),
        payee: { name: "Film Club" },
        account: { name: "Checking" },
        amount: { kind: "exact", expected: { cents: -1200 } },
        repeats: null,
        postsAutomatically: false,
      },
    });
    expect(
      await leavingNoTrace(() => q.call<Made>("create_schedule", STREAMING)),
    ).toEqual({ ...made, created: false });
    const paid = await q.call<{ schedule: unknown }>("create_transaction", {
      account: "Checking",
      date: today(),
      amount: "12",
      direction: "out",
      payee: "Film Club",
      requestKey: "q-streaming-paid",
    });
    expect(paid.schedule).toEqual({ id: made.schedule.id, name: "Streaming" });
  });

  it("creates a transfer that posts by itself, and posts nothing now", async () => {
    const made = await q.call<{ schedule: ScheduleLine }>("create_schedule", {
      name: "Rainy day",
      account: "Checking",
      transferTo: "Savings",
      amount: exact("-20"),
      dates: { repeats: { frequency: "monthly", start: today() } },
      postsAutomatically: true,
      requestKey: "q-rainy-day",
    });
    expect(made.schedule).toMatchObject({
      transferTo: { name: "Savings" },
      postsAutomatically: true,
      status: "due",
    });
  });

  it("refuses a name taken, a likely twin and a key used for another", () =>
    refuses("create_schedule", [
      [{ ...STREAMING, amount: exact("-13") }, /key was used/],
      [
        { ...STREAMING, name: "rent", newPayee: "X", requestKey: "q-other-1" },
        /already has that name/,
      ],
      [
        {
          ...STREAMING,
          name: "More rain",
          newPayee: undefined,
          transferTo: "Savings",
          amount: exact("-20"),
          requestKey: "q-other-2",
        },
        /possible-duplicate/,
      ],
      [
        { ...STREAMING, payee: "Landlord", requestKey: "q-other-3" },
        /exactly one/,
      ],
    ]));

  it("doesn't bring back one deleted since", async () => {
    const { id } = await line("Streaming");
    await inActual(userQ, () => api.deleteSchedule(id), { asleep: true });
    await refuses("create_schedule", [[STREAMING, /deleted since/]]);
    // What paid it names no schedule any more.
    const [paid] = await q.rows({ payee: "Film Club" });
    expect(paid).not.toHaveProperty("schedule");
  });
});

it("posted nothing in all of it, and logged ids alone", async () => {
  const rows = await q.rows({ start: today() });
  expect(rows.map(({ amount }) => amount.cents)).not.toContain(USER_Q_DUE);
  expect((await line("Gym")).status).toBe("due");
  const writes = logLines(q.server.stderr()).filter(
    (entry) => entry.event === "write",
  );
  expect(writes.length).toBeGreaterThan(20);
  expect(
    writes.some((entry) =>
      JSON.stringify(entry.before ?? {}).includes("schedule"),
    ),
  ).toBe(true);
  expect(loggedText(q.server.stderr())).not.toMatch(
    /Rent|Landlord|Film Club|Streaming|95000/,
  );
});
