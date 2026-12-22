// Finding a new transaction's schedule over a fake library: what is run,
// what is taken from it, and when it isn't run. That Actual then doesn't
// add the payment again is tested end to end
// (test/e2e/writes-user-h.test.ts).

import type * as api from "@actual-app/api";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NewRow } from "./new-rows.js";
import { findSchedule, mayMakePayee, whyNotChecked } from "./schedule-link.js";
import type { Payee } from "./types.js";

const { rules } = vi.hoisted(() => ({
  rules: { actions: [] as unknown[] },
}));
vi.mock("@actual-app/api", () => ({
  getRules: async () => [{ actions: rules.actions }],
}));

const PAYEES: readonly Payee[] = [
  { id: "p1", name: "Corner Market", transferAccountId: null },
  { id: "p2", name: "Savings", transferAccountId: "savings" },
];
const ROW: NewRow = {
  id: "t1",
  account: "checking",
  date: "2026-12-01",
  amount: -1250,
  cleared: false,
};

/** Rules that answer each row with `results`, in order. */
function setup(...results: (Record<string, unknown> | Error)[]) {
  const sent: unknown[] = [];
  const library = {
    send: async (name: string, { transaction }: { transaction: object }) => {
      sent.push([name, structuredClone(transaction)]);
      const result = results[sent.length - 1];
      if (result instanceof Error) throw result;
      return Object.assign(transaction, result);
    },
  } as unknown as Awaited<ReturnType<typeof api.init>>;
  return {
    sent,
    find: (rows: readonly NewRow[], payees = async () => PAYEES) =>
      findSchedule(library, rows, payees),
    why: (rows: readonly NewRow[], payees = async () => PAYEES) =>
      whyNotChecked(library, rows, payees),
  };
}

beforeEach(() => {
  rules.actions = [{ op: "link-schedule", field: null, value: "s1" }];
});

describe("findSchedule", () => {
  it("runs the rules over the row, and takes the schedule alone", async () => {
    const { find, sent } = setup({ schedule: "s1", amount: 1, category: "x" });
    const row = { ...ROW };
    expect(await find([row])).toEqual({ scheduleId: "s1", notChecked: null });
    expect(sent).toEqual([["rules-run", { ...ROW, notes: null }]]);
    // What the rules changed isn't in what will be sent.
    expect(row).toEqual(ROW);
  });

  it("finds none when no rule names one", async () => {
    expect(await setup({}).find([ROW])).toEqual({
      scheduleId: null,
      notChecked: null,
    });
  });

  it("tries the other side of a transfer when the first has none", async () => {
    const other = { ...ROW, id: "t2" };
    const second = setup({}, { schedule: "s1" });
    expect((await second.find([ROW, other])).scheduleId).toBe("s1");
    expect(second.sent).toHaveLength(2);
    const first = setup({ schedule: "s1" });
    await first.find([ROW, other]);
    expect(first.sent).toHaveLength(1);
  });

  it("runs none of them when one may make a payee, and says so", async () => {
    rules.actions.push({ op: "set", field: "payee_name", value: "Nobody" });
    const { find, sent } = setup({ schedule: "s1" });
    expect(await find([ROW])).toEqual({
      scheduleId: null,
      notChecked: "may-make-payee",
    });
    expect(sent).toEqual([]);
  });

  it("finds none, and says so, when the rules fail", async () => {
    const { find } = setup(new Error("broken"));
    expect(await find([ROW])).toEqual({
      scheduleId: null,
      notChecked: "failed",
    });
  });

  it("finds none, and says so, when a rule split it first", async () => {
    const parts = { payee: null, subtransactions: [{}, {}] };
    expect(await setup(parts).find([ROW])).toEqual({
      scheduleId: null,
      notChecked: "split",
    });
    const linked = setup({ ...parts, schedule: "s1" });
    expect(await linked.find([ROW])).toEqual({
      scheduleId: "s1",
      notChecked: null,
    });
  });

  it("runs none, and has nothing to warn of, when no rule names a schedule", async () => {
    rules.actions = [
      { op: "set", field: "payee_name", value: "Nobody" },
      { op: "set-split-amount", field: null, value: 50 },
    ];
    const { find, sent } = setup(new Error("broken"));
    expect(await find([ROW])).toEqual({ scheduleId: null, notChecked: null });
    expect(sent).toEqual([]);
  });

  it.each([
    ["split", { subtransactions: [{}, {}] }],
    ["failed", new Error("broken")],
  ])(
    "tries a transfer's other side when the first is %s",
    async (notChecked, first) => {
      const sides = [ROW, { ...ROW, id: "t2" }];
      expect(await setup(first, { schedule: "s1" }).find(sides)).toEqual({
        scheduleId: "s1",
        notChecked: null,
      });
      expect(await setup(first, {}).find(sides)).toEqual({
        scheduleId: null,
        notChecked,
      });
    },
  );

  it.each([{ schedule: "s1" }, new Error("broken")])(
    "fails when a payee was made all the same, whatever came of the rules",
    async (result) => {
      const reads = [PAYEES, [...PAYEES, ...PAYEES]];
      await expect(
        setup(result).find([ROW], async () => reads.shift() ?? []),
      ).rejects.toMatchObject({ code: "actual-error" });
    },
  );
});

describe("whyNotChecked", () => {
  it("says why, and nothing of a schedule found", async () => {
    expect(await setup({ schedule: "s1" }).why([ROW])).toBeNull();
    expect(await setup(new Error("broken")).why([ROW])).toBe("failed");
  });

  it("doesn't fail when a payee was made: nothing is sent after", async () => {
    const reads = [PAYEES, [...PAYEES, ...PAYEES]];
    const why = await setup({}).why([ROW], async () => reads.shift() ?? []);
    expect(why).toBe("may-make-payee");
  });
});

describe("mayMakePayee", () => {
  const set = (value: unknown, options?: object) => [
    { op: "set", field: "payee_name", value, ...(options && { options }) },
  ];

  it("takes a name a payee has, in any case, and every other action", () => {
    expect(mayMakePayee(set("corner MARKET"), PAYEES)).toBe(false);
    const others = [
      { op: "set", field: "payee", value: "p1" },
      { op: "set", field: "notes", value: "x", options: { template: "x" } },
      { op: "link-schedule", field: null, value: "s1" },
      { op: "delete-transaction", field: null, value: null },
    ];
    expect(mayMakePayee(others, PAYEES)).toBe(false);
  });

  it.each([
    ["nobody has", set("Nobody")],
    ["with a space too many", set("Corner Market ")],
    ["of an account, whose payee is stored without one", set("Savings")],
    ["that is empty", set(null)],
    ["from a template", set("Corner Market", { template: "{{notes}}" })],
    ["from a formula", set("Corner Market", { formula: "=notes" })],
  ])("finds a name %s", (_, actions) => {
    expect(mayMakePayee(actions, PAYEES)).toBe(true);
  });
});
