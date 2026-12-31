// What is relied on of the rules in Actual, or is why something is refused
// (decision 0052). These tests hold the installed version of Actual to what was
// read of it, against the real one: when an update of it breaks one, the test's
// name says what changed. User T's contract budget is this file's.

import * as api from "@actual-app/api";
import { describe, expect, it } from "vitest";
import { context } from "./helpers.js";
import { inActual } from "./in-actual.js";

const { userTContract: person } = context();
const category = (key: string) => person.categoryIds[key] as string;
const payee = (name: string) => person.payeeIds[name] as string;

type Library = Awaited<ReturnType<typeof api.init>>;
type Part = Record<string, unknown>;

const add = async (
  library: Library,
  conditions: readonly Part[],
  actions: readonly Part[],
  more: Part = {},
) =>
  (await library.send("rule-add", {
    stage: null,
    conditionsOp: "and",
    conditions,
    actions,
    ...more,
  } as never)) as { id: string; error?: unknown };

const run = async (library: Library, row: Part): Promise<Part> => ({
  ...(await library.send("rules-run", {
    transaction: {
      account: person.accountIds.checking,
      date: "2026-12-01",
      amount: -1000,
      notes: null,
      ...row,
    } as never,
  })),
});

const isPaidTo = (name: string) => ({
  field: "payee",
  op: "is",
  value: payee(name),
});
const sets = (field: string, value: unknown) => ({ op: "set", field, value });
const known = async (id: string) =>
  (await api.getRules()).find((rule) => rule.id === id);

describe("rule-add", () => {
  it("answers the id, and checks neither its ids nor for another alike", () =>
    inActual(person, async (library) => {
      const parts = [
        [isPaidTo("Kiosk")],
        [sets("category", "no-such-category")],
      ] as const;
      const one = await add(library, ...parts);
      const two = await add(library, ...parts);
      expect(one.id).not.toBe(two.id);
      expect(await known(one.id)).toMatchObject({
        stage: null,
        conditionsOp: "and",
        conditions: parts[0],
        actions: parts[1],
      });
      expect(await run(library, { payee: payee("Kiosk") })).toMatchObject({
        category: "no-such-category",
      });
      for (const { id } of [one, two]) await library.send("rule-delete", id);
    }));

  it("answers an error for a value of another kind, and adds nothing", () =>
    inActual(person, async (library) => {
      const before = (await api.getRules()).length;
      const wrong = [{ field: "amount", op: "is", value: "ten" }];
      const made = await add(library, wrong, [sets("notes", "x")]);
      expect(made.error).toBeTruthy();
      expect(await api.getRules()).toHaveLength(before);
    }));
});

it("rule-update replaces the whole rule, a schedule's too", () =>
  inActual(person, async (library) => {
    const { id } = await add(
      library,
      [isPaidTo("Kiosk")],
      [sets("category", category("food"))],
    );
    const to = {
      id,
      stage: "post",
      conditionsOp: "or",
      conditions: [{ field: "notes", op: "contains", value: "Tea" }],
      actions: [{ op: "append-notes", value: "!" }],
    };
    expect(await library.send("rule-update", to as never)).toMatchObject({
      id,
    });
    expect(await known(id)).toMatchObject(to);
    await library.send("rule-delete", id);
    // Which is why the tool refuses it: the schedule would say something else.
    const ofSchedule = (await api.getRules()).find(({ actions }) =>
      actions.some(({ op }) => op === "link-schedule"),
    );
    if (ofSchedule === undefined) throw new Error("no schedule's rule");
    const changed = { ...ofSchedule, stage: "pre" };
    await library.send("rule-update", changed as never);
    expect(await known(ofSchedule.id)).toMatchObject({ stage: "pre" });
    await library.send("rule-update", ofSchedule as never);
  }));

it("rule-delete marks it deleted, and answers false for a schedule's", () =>
  inActual(person, async (library) => {
    const { id } = await add(
      library,
      [isPaidTo("Kiosk")],
      [sets("notes", "x")],
    );
    expect(await library.send("rule-delete", id)).toBe(true);
    expect(await known(id)).toBeUndefined();
    const dead = (await api.aqlQuery(
      api.q("rules").filter({ id }).withDead().select(["id", "tombstone"]),
    )) as { data: unknown[] };
    expect(dead.data).toEqual([{ id, tombstone: true }]);
    const rule = (await api.getRules()).find(({ actions }) =>
      actions.some(({ op }) => op === "link-schedule"),
    );
    expect(await library.send("rule-delete", rule?.id as never)).toBe(false);
    expect(await known(rule?.id as string)).toBeDefined();
  }));

describe("running them", () => {
  /** The notes that one rule with these conditions leaves; null if it doesn't run. */
  const matching = async (
    library: Library,
    conditions: readonly Part[],
    rows: readonly Part[],
  ) => {
    const { id } = await add(library, conditions, [sets("notes", "matched")]);
    const matched: boolean[] = [];
    for (const row of rows) {
      matched.push((await run(library, row)).notes === "matched");
    }
    await library.send("rule-delete", id);
    return matched;
  };

  it("two with the same conditions go by their ids, and the last one wins", () =>
    inActual(person, async (library) => {
      const made: { id: string; notes: string }[] = [];
      for (const notes of ["one", "two", "three"]) {
        const { id } = await add(
          library,
          [isPaidTo("Kiosk")],
          [sets("notes", notes)],
        );
        made.push({ id, notes });
      }
      const last = made.reduce((a, b) => (a.id > b.id ? a : b));
      const { notes } = await run(library, { payee: payee("Kiosk") });
      expect(notes).toBe(last.notes);
      for (const { id } of made) await library.send("rule-delete", id);
    }));

  it("one with a value runs after one with a list, whatever their ids", () =>
    inActual(person, async (library) => {
      const kiosk = payee("Kiosk");
      const list = { field: "payee", op: "oneOf", value: [kiosk] };
      // Made on both sides of the other, so chance would seldom pass.
      const ids: string[] = [];
      for (const [condition, notes] of [
        [list, "list"],
        [isPaidTo("Kiosk"), "value"],
        [list, "list"],
        [list, "list"],
        [list, "list"],
      ] as const) {
        const { id } = await add(library, [condition], [sets("notes", notes)]);
        ids.push(id);
      }
      expect((await run(library, { payee: kiosk })).notes).toBe("value");
      for (const id of ids) await library.send("rule-delete", id);
    }));

  it("one with no condition never runs", () =>
    inActual(person, async (library) => {
      expect(await matching(library, [], [{}])).toEqual([false]);
    }));

  it("an amount has its sign, or is only money in or out without it", () =>
    inActual(person, async (library) => {
      const rows = [-1000, 1000, -1080].map((amount) => ({ amount }));
      const amount = (op: string, value: unknown, options?: Part) =>
        matching(
          library,
          [{ field: "amount", op, value, ...(options && { options }) }],
          rows,
        );
      expect(await amount("is", -1000)).toEqual([true, false, false]);
      const outflow = { outflow: true };
      expect(await amount("is", 1000, outflow)).toEqual([true, false, false]);
      expect(await amount("is", 1000, { inflow: true })).toEqual([
        false,
        true,
        false,
      ]);
      // Within 7.5%.
      expect(await amount("isapprox", 1000, outflow)).toEqual([
        true,
        false,
        false,
      ]);
      expect(await amount("isapprox", 1010, outflow)).toEqual([
        true,
        false,
        true,
      ]);
      const either = { num1: 1100, num2: 1050 };
      expect(await amount("isbetween", either, outflow)).toEqual([
        false,
        false,
        true,
      ]);
    }));

  it("text is compared in either case, and null is no payee or category", () =>
    inActual(person, async (library) => {
      const texts = [{ imported_payee: "THE KIOSK 12" }, {}];
      const contains = { op: "contains", value: "Kiosk" };
      expect(
        await matching(
          library,
          [{ field: "imported_payee", ...contains }],
          texts,
        ),
      ).toEqual([true, false]);
      const rows = [{ payee: payee("Kiosk"), category: category("food") }, {}];
      for (const field of ["payee", "category"]) {
        const none = [{ field, op: "is", value: null }];
        expect(await matching(library, none, rows)).toEqual([false, true]);
      }
      // Which is why such a condition is read-only here: it looks in the id.
      const inId = [{ field: "payee", ...contains }];
      expect(await matching(library, inId, rows)).toEqual([false, false]);
    }));

  it("a text that isn't there is empty, for `is` and for `isNot`", () =>
    inActual(person, async (library) => {
      for (const field of ["notes", "imported_payee"]) {
        const rows = [{ [field]: "Tea" }, { [field]: null }];
        const empty = (op: string) =>
          matching(library, [{ field, op, value: "" }], rows);
        // Which is why it is refused: it fits all that have none.
        expect(await empty("is")).toEqual([false, true]);
        expect(await empty("isNot")).toEqual([true, false]);
      }
    }));

  it("a list of one is its value, but of none for a payee that isn't there", () =>
    inActual(person, async (library) => {
      const kiosk = payee("Kiosk");
      const rows = [{ payee: kiosk }, { payee: payee("Bakery") }, {}];
      const of = (op: string, value: unknown) =>
        matching(library, [{ field: "payee", op, value }], rows);
      expect(await of("is", kiosk)).toEqual([true, false, false]);
      expect(await of("oneOf", [kiosk])).toEqual([true, false, false]);
      expect(await of("isNot", kiosk)).toEqual([false, true, true]);
      expect(await of("notOneOf", [kiosk])).toEqual([false, true, false]);
    }));

  it("one that replaces a payee keeps its schedule's from acting", () =>
    inActual(person, async (library) => {
      const rent = {
        payee: payee("Landlord"),
        amount: -90000,
        date: "2036-01-05",
      };
      expect((await run(library, rent)).schedule).toBeTruthy();
      const { id } = await add(
        library,
        [isPaidTo("Landlord")],
        [sets("payee", payee("Kiosk"))],
      );
      expect((await run(library, rent)).schedule).toBeFalsy();
      await library.send("rule-delete", id);
    }));

  it("a rule can give the payee of an account, as for half a transfer", () =>
    inActual(person, async (library) => {
      const savings = (await api.getPayees()).find(
        ({ transfer_acct }) => transfer_acct === person.accountIds.savings,
      );
      const { id } = await add(
        library,
        [isPaidTo("Kiosk")],
        [sets("payee", savings?.id)],
      );
      expect(await run(library, { payee: payee("Kiosk") })).toMatchObject({
        payee: savings?.id,
      });
      await library.send("rule-delete", id);
    }));
});

it("categorizing in the app can make a rule by itself", () =>
  inActual(person, async (library) => {
    const before = (await api.getRules()).length;
    const { data } = (await api.aqlQuery(
      api
        .q("transactions")
        .filter({ payee: payee("Bakery") })
        .select("*"),
    )) as { data: Part[] };
    const copies = [1, 2, 3].map((day) => ({
      ...data[0],
      id: `learned-${day}`,
      date: `2026-11-1${day}`,
    }));
    await library.send("transactions-batch-update", {
      added: copies as never,
      runTransfers: false,
    });
    await library.send("transactions-batch-update", {
      updated: copies.map(({ id }) => ({ id, category: category("food") })),
      learnCategories: true,
      runTransfers: false,
    });
    const made = (await api.getRules()).filter(({ conditions }) =>
      conditions.some(({ value }) => value === payee("Bakery")),
    );
    expect(await api.getRules()).toHaveLength(before + 1);
    expect(made).toMatchObject([
      { actions: [{ field: "category", value: category("food") }] },
    ]);
  }));
