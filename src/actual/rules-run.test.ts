// Running the person's rules over a fake library: what is run, when it
// isn't, and what is kept of a failure. What Actual's own rules do is tested
// end to end (test/e2e/writes-user-j.test.ts).

import type * as api from "@actual-app/api";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NewRow } from "./new-rows.js";
import { mayMakePayee, openRules } from "./rules-run.js";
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
const LINK = { op: "link-schedule", field: null, value: "s1" };

/** The rules over a library that answers `result`, or throws it. */
function open(
  result: Record<string, unknown> | Error,
  readPayees = async () => PAYEES,
) {
  const send = vi.fn(async (_: string, args: { transaction: object }) => {
    if (result instanceof Error) throw result;
    return Object.assign(args.transaction, result);
  });
  const library = { send } as unknown as Awaited<ReturnType<typeof api.init>>;
  return { send, opened: openRules(library, readPayees) };
}

beforeEach(() => {
  rules.actions = [];
});

describe("openRules", () => {
  it("runs none over a row that Actual would look for as another", async () => {
    const { send, opened } = open({ category: "food" });
    const rules = await opened;
    for (const odd of [{ id: "$id" }, { account: "x'" }]) {
      expect(await rules.run({ ...ROW, ...odd })).toEqual({ notRun: "failed" });
    }
    expect(send).not.toHaveBeenCalled();
  });

  it("answers the row as the rules leave it, and doesn't touch the one given", async () => {
    const { send, opened } = open({ category: "food" });
    const row = { ...ROW };
    expect(await (await opened).run(row)).toEqual({
      ruled: { ...ROW, notes: null, category: "food" },
    });
    expect(send.mock.calls[0]?.[0]).toBe("rules-run");
    expect(row).toEqual(ROW);
  });

  it("keeps nothing of what a failure says", async () => {
    const { opened } = open(new Error("rent is 1234"));
    expect(await (await opened).run(ROW)).toEqual({ notRun: "failed" });
  });

  it("runs none when one may make a payee", async () => {
    rules.actions = [{ op: "set", field: "payee_name", value: "Nobody" }];
    const { send, opened } = open({});
    expect(await (await opened).run(ROW)).toEqual({ notRun: "may-make-payee" });
    expect(send).not.toHaveBeenCalled();
  });

  it("refuses when a payee was made all the same, and says what helps", async () => {
    const making = () => {
      const reads = [PAYEES, [...PAYEES, ...PAYEES]];
      return open({}, async () => reads.shift() ?? []);
    };
    const refusal = async () => {
      const opened = await making().opened;
      await opened.run(ROW);
      expect(opened.madePayee()).toBe(true);
      try {
        opened.checkMadeNoPayee();
      } catch (thrown) {
        expect(thrown).toMatchObject({ code: "actual-error" });
        return String((thrown as { reason?: string }).reason);
      }
      throw new Error("expected a refusal");
    };
    expect(await refusal()).toContain("applyRules: false");
    // Those are run for the schedule in any case: it would fail again.
    rules.actions = [LINK];
    expect(await refusal()).not.toContain("applyRules");
    const fine = await open({}).opened;
    await fine.run(ROW);
    expect(() => fine.checkMadeNoPayee()).not.toThrow();
  });

  it("serves several rows: a payee made between two isn't the rules'", async () => {
    let payees = PAYEES;
    const making = { value: false };
    const make = (id: string) => {
      payees = [...payees, { id, name: id, transferAccountId: null }];
    };
    const library = {
      send: async (_: string, { transaction }: { transaction: object }) => {
        if (making.value) make("by a rule");
        return transaction;
      },
    } as unknown as Awaited<ReturnType<typeof api.init>>;
    const opened = await openRules(library, async () => payees);
    for (const id of ["Book Shop", "Bakery"]) {
      make(id);
      await opened.run(ROW);
    }
    expect(opened.madePayee()).toBe(false);
    // One they made is still known after the rows that follow.
    making.value = true;
    await opened.run(ROW);
    making.value = false;
    await opened.run(ROW);
    expect(() => opened.checkMadeNoPayee()).toThrow();
  });

  it("knows whether any links a schedule", async () => {
    expect((await open({}).opened).linkSchedules).toBe(false);
    rules.actions = [LINK];
    expect((await open({}).opened).linkSchedules).toBe(true);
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
