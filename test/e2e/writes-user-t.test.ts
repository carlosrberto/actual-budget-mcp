// Listing, creating, changing and deleting rules, through MCP against the real
// Actual: what each says, what changes and nothing else, what is refused, that a
// repeat never does it twice, and that a new transaction is filled in by them.
// User T's budget is this file's alone.

import * as api from "@actual-app/api";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ENV } from "../../src/config.js";
import type { ListRulesOutput } from "../../src/tools/list-rules.js";
import { type HoldProxy, startHoldProxy } from "../harness/hold-proxy.js";
import { context } from "./helpers.js";
import { inActual } from "./in-actual.js";
import { leakedSecrets, loggedText, logLines } from "./mcp.js";
import { type Changed, cutShort, type Writer, writer } from "./writes.js";

type Args = Record<string, unknown>;
type Shown = ListRulesOutput["rules"][number];

interface Answer {
  readonly created?: boolean;
  readonly changed?: boolean;
  readonly deleted?: boolean;
  readonly previous?: Shown;
  readonly rule: Shown;
}

const LIST = "list_rules";
const CREATE = "create_rule";
const UPDATE = "update_rule";
const DELETE = "delete_rule";

const { userT, serverUrl } = context();

let proxy: HoldProxy;
let t: Writer;
beforeAll(async () => {
  proxy = await startHoldProxy(serverUrl);
  t = await writer(userT, { [ENV.serverUrl]: proxy.url });
});
afterAll(async () => {
  await t?.server.close();
  await proxy?.close();
});

const call = (tool: string, args: Args) => t.call<Answer>(tool, args);
const listed = (args: Args = {}) => t.call<ListRulesOutput>(LIST, args);

/** The one rule with that in its line. */
async function ruleOf(search: string): Promise<Shown> {
  const { rules } = await listed({ search });
  const [rule, another] = rules;
  if (rule === undefined || another !== undefined) {
    throw new Error(`${rules.length} rules have ${search}`);
  }
  return rule;
}

/** Refused, with Actual's server as it was. */
async function refused(tool: string, args: Args): Promise<string> {
  const before = await t.messages();
  const said = await t.refused(tool, args);
  expect(await t.messages()).toBe(before);
  return said;
}

/** The same call again: it answers that it is so, and sends nothing. */
async function repeated(tool: string, args: Args): Promise<Answer> {
  const before = await t.messages();
  const answer = await call(tool, args);
  expect(await t.messages()).toBe(before);
  return answer;
}

/** Every rule as Actual has it, by id. */
const stored = async () =>
  new Map(
    (await inActual(userT, () => api.getRules())).map((rule) => [
      rule.id,
      rule,
    ]),
  );

let spent = 0;
/** Adds a payment that says no category; what was saved. */
const pay = (payee: string, more: Args = {}) => {
  spent += 1;
  return t.call<Changed & { readonly filledByRules: readonly string[] }>(
    "create_transaction",
    {
      account: "Checking",
      date: "2026-12-01",
      amount: `${spent}`,
      direction: "out",
      payee,
      requestKey: `user-t-payment-${spent}`,
      ...more,
    },
  );
};

const paidTo = (value: string) => ({ field: "payee", op: "is", value });
const categorize = (value: string) => ({ does: "set-category", value });

describe("listing", () => {
  it("says each rule in words, and what is read-only", async () => {
    const { rules, total, nextOffset } = await listed();
    expect({ total, nextOffset }).toEqual({ total: 5, nextOffset: null });
    expect(rules[0]?.text).toBe(
      'Before other rules, if payee is "Cinema": set the category to "Fun"; add " #out" after the notes.',
    );
    expect(
      rules
        .map(({ text, readOnly }) => [text.split(":")[0], readOnly])
        .slice(1)
        .sort(),
    ).toEqual([
      ['If payee is "Bakery"', null],
      ['If payee is "Corner Market"', "unsupported"],
      ['If payee is "Gym"', "unsupported"],
      [expect.stringContaining('If payee is "Landlord"'), "schedule"],
    ]);
    expect(await ruleOf("Bakery")).toMatchObject({
      text: 'If payee is "Bakery": set the category to "Food".',
      stage: "default",
      conditionsOp: "and",
      conditions: [{ field: "payee", op: "is", value: userT.payeeIds.Bakery }],
      actions: [categorize(userT.categoryIds.food as string)],
      schedule: null,
      names: [
        { id: userT.payeeIds.Bakery, kind: "payee", name: "Bakery" },
        { id: userT.categoryIds.food, kind: "category", name: "Food" },
      ],
    });
    expect(await ruleOf("Landlord")).toMatchObject({
      schedule: { name: "Rent" },
      conditions: null,
      actions: null,
    });
    expect((await ruleOf("Gym")).text).toContain("{{account_name}}");
  });

  it("finds those of a payee or a category, and a page at a time", async () => {
    const textsOf = async (args: Args) =>
      (await listed(args)).rules.map(({ text }) => text.split(":")[0]).sort();
    expect(await textsOf({ payee: "corner market" })).toEqual([
      'If payee is "Corner Market"',
    ]);
    expect(await textsOf({ category: "Fun" })).toEqual([
      'Before other rules, if payee is "Cinema"',
      'If payee is "Corner Market"',
    ]);
    expect(await textsOf({ category: "Fun", search: "CINEMA" })).toHaveLength(
      1,
    );
    expect(await listed({ limit: 2, offset: 2 })).toMatchObject({
      total: 5,
      nextOffset: 4,
    });
    expect(await t.refused(LIST, { payee: "Bakry" })).toMatch(/Bakery/);
  });
});

describe("creating", () => {
  const args = {
    conditions: [paidTo("Kiosk")],
    actions: [categorize("🛵 Delivery")],
  };

  it("fills in the next transaction, and changes none there is", async () => {
    expect((await pay("Kiosk")).transaction.category).toBeNull();
    const misspelled = { ...args, actions: [categorize("Delivery")] };
    expect(await refused(CREATE, misspelled)).toMatch(/🛵 Delivery/);
    const asked = Date.now();
    const { created, rule } = await call(CREATE, args);
    expect(proxy.changesSince(asked)).toBe(1);
    expect({ created, text: rule.text }).toEqual({
      created: true,
      text: 'If payee is "Kiosk": set the category to "🛵 Delivery".',
    });
    expect(await repeated(CREATE, args)).toMatchObject({
      created: false,
      rule: { id: rule.id },
    });
    expect((await stored()).get(rule.id)).toMatchObject({
      stage: null,
      conditionsOp: "and",
      conditions: [paidTo(userT.payeeIds.Kiosk as string)],
      actions: [
        { op: "set", field: "category", value: userT.categoryIds.delivery },
      ],
    });
    const { transaction, filledByRules } = await pay("Kiosk");
    expect(transaction.category).toBe("🛵 Delivery");
    expect(filledByRules).toEqual(["category"]);
    const before = await t.rows({ payee: "Kiosk", end: "2026-11-30" });
    expect(before.map(({ category }) => category)).toEqual(["Fun"]);
  });

  it("writes every kind of condition as Actual reads it", async () => {
    const { rule } = await call(CREATE, {
      stage: "post",
      conditions: [
        { field: "importedPayee", op: "oneOf", value: ["TEA 1", "Tea 2"] },
        { field: "importedPayee", op: "contains", value: "tea" },
        { field: "notes", op: "isNot", value: "" },
        { field: "account", op: "notOneOf", value: ["Savings"] },
        { field: "category", op: "is", value: null },
        {
          field: "amount",
          op: "isBetween",
          value: ["20", "12.50"],
          direction: "out",
        },
        { field: "amount", op: "lt", value: "-1" },
      ],
      actions: [
        { does: "set-payee", value: "Cinema" },
        { does: "prepend-notes", value: "Tea: " },
      ],
    });
    expect(rule.text).toBe(
      'After other rules, if imported payee is one of "TEA 1", "Tea 2" and imported payee contains "tea" and notes is not "" and account is none of "Savings" and category is nothing and money out is between $20.00 and $12.50 and amount is less than -$1.00 (money out): set the payee to "Cinema"; add "Tea: " before the notes.',
    );
    const ran = await inActual(userT, async (library) => {
      const run = async (more: Args) =>
        library.send("rules-run", {
          transaction: {
            account: userT.accountIds.checking,
            date: "2026-12-01",
            amount: -1500,
            notes: "green",
            imported_payee: "tea 2",
            ...more,
          } as never,
        });
      return [await run({}), await run({ amount: -2500 })];
    });
    expect(ran).toMatchObject([
      { payee: userT.payeeIds.Cinema, notes: "Tea: green" },
      { notes: "green" },
    ]);
    // Given back as it is shown, it is the same rule.
    const { conditions, actions, stage } = rule;
    expect(
      await repeated(CREATE, { conditions, actions, stage }),
    ).toMatchObject({ created: false, rule: { id: rule.id } });
  });

  it("says which rules and schedules it may stop", async () => {
    const answer = await t.call<{
      rule: Shown;
      mayStop: { schedule: string | null }[];
    }>(CREATE, {
      conditions: [paidTo("Landlord")],
      actions: [{ does: "set-payee", value: "Kiosk" }],
    });
    expect(answer.mayStop).toMatchObject([{ schedule: "Rent" }]);
    const { id, text } = answer.rule;
    await call(DELETE, { rule: id, current: text });
  });

  it.each<[string, Args, RegExp]>([
    [
      "sets what another with its conditions does",
      { conditions: [paidTo("Bakery")], actions: [categorize("Fun")] },
      /change that one instead/,
    ],
    [
      "does so with a list of one",
      {
        conditions: [{ field: "payee", op: "oneOf", value: ["Bakery"] }],
        actions: [categorize("Fun")],
      },
      /change that one instead/,
    ],
    [
      "would fit every transaction typed in by hand",
      {
        conditions: [{ field: "importedPayee", op: "is", value: "" }],
        actions: [categorize("Fun")],
      },
      /fits every transaction that has none/,
    ],
    [
      "sets the payee of an account",
      {
        conditions: [paidTo("Bakery")],
        actions: [{ does: "set-payee", value: "Savings" }],
      },
      /half a transfer/,
    ],
    [
      "has an operation that its field can't",
      {
        conditions: [{ field: "payee", op: "contains", value: "Bakery" }],
        actions: [categorize("Fun")],
      },
      /takes is, isNot, oneOf, notOneOf/,
    ],
    [
      "sets one thing twice",
      {
        conditions: [paidTo("Gym")],
        actions: [categorize("Fun"), categorize("Food")],
      },
      /each field once/,
    ],
  ])("refuses one that %s", async (_, asked, why) => {
    expect(await refused(CREATE, asked)).toMatch(why);
  });

  it("is found by a repeat when the answer was lost", async () => {
    const lost = {
      conditions: [{ field: "notes", op: "contains", value: "lost" }],
      actions: [categorize("Fun")],
    };
    const said = await cutShort(t, proxy, CREATE, lost, () =>
      proxy.releaseLosingAnswer(),
    );
    expect(said).toMatch(/write-unconfirmed/);
    await call(CREATE, lost);
    expect((await listed({ search: '"lost"' })).total).toBe(1);
  });
});

describe("changing", () => {
  it("replaces what is asked, and leaves the rest as it was", async () => {
    const { id, text } = await ruleOf('Cinema": set');
    const before = await stored();
    const args = {
      rule: id,
      current: text,
      changes: {
        conditions: [paidTo("Cinema"), paidTo("Gym")],
        conditionsOp: "or",
      },
    };
    const { changed, previous, rule } = await call(UPDATE, args);
    expect({ changed, was: previous?.text }).toEqual({
      changed: true,
      was: text,
    });
    expect(rule.text).toBe(
      'Before other rules, if payee is "Cinema" or payee is "Gym": set the category to "Fun"; add " #out" after the notes.',
    );
    expect(await repeated(UPDATE, args)).toMatchObject({ changed: false });
    const after = await stored();
    const [was, is] = [before.get(id), after.get(id)];
    expect(is).toMatchObject({ stage: was?.stage, actions: was?.actions });
    expect(is?.actions).toMatchObject([
      { options: { splitIndex: 0 } },
      { options: { splitIndex: 0 } },
    ]);
    before.delete(id);
    after.delete(id);
    expect(after).toEqual(before);
    const { transaction } = await pay("Cinema", { notes: "Film" });
    expect(transaction).toMatchObject({
      category: "Fun",
      notes: "Film",
    });
  });

  it("refuses one that says something else by now", async () => {
    const { id } = await ruleOf("Bakery");
    const said = await refused(UPDATE, {
      rule: id,
      current: 'If payee is "Bakery": set the category to "Fun".',
      changes: { stage: "post" },
    });
    expect(said).toMatch(/changed-since/);
    expect(said).not.toMatch(/Bakery/);
  });

  it("refuses to be made another, or to disagree with it", async () => {
    const { id, text } = await ruleOf("Kiosk");
    const to = (changes: Args) => ({ rule: id, current: text, changes });
    expect(
      await refused(
        UPDATE,
        to({ conditions: [paidTo("Bakery")], actions: [categorize("Food")] }),
      ),
    ).toMatch(/delete this one instead/);
    expect(
      await refused(UPDATE, to({ conditions: [paidTo("Bakery")] })),
    ).toMatch(/change that one instead/);
  });

  it.each([
    ["a schedule's", "Landlord", /a schedule's/],
    ["one that splits", "Corner Market", /can't be written from here/],
  ])("refuses %s", async (_, search, why) => {
    const { id, text } = await ruleOf(search);
    const args = { rule: id, current: text, changes: { stage: "pre" } };
    expect(await refused(UPDATE, args)).toMatch(why);
  });
});

describe("deleting", () => {
  it("fills in no more, and answers what the rule was", async () => {
    const { id, text } = await ruleOf("Bakery");
    const args = { rule: id, current: text };
    expect(await refused(DELETE, { ...args, current: "x" })).toMatch(
      /changed-since/,
    );
    const { deleted, rule } = await call(DELETE, args);
    expect({ deleted, text: rule.text }).toEqual({ deleted: true, text });
    expect(await repeated(DELETE, args)).toEqual({
      deleted: false,
      rule: null,
    });
    expect((await stored()).has(id)).toBe(false);
    expect((await pay("Bakery")).transaction.category).toBeNull();
    // With what the answer had, it is there again.
    const { conditions, actions } = rule;
    expect(await call(CREATE, { conditions, actions })).toMatchObject({
      created: true,
      rule: { text },
    });
  });

  it("deletes one that can't be changed, and never a schedule's", async () => {
    const split = await ruleOf("Corner Market");
    expect(
      await call(DELETE, { rule: split.id, current: split.text }),
    ).toMatchObject({ deleted: true, rule: { readOnly: "unsupported" } });
    const rent = await ruleOf("Landlord");
    expect(
      await refused(DELETE, { rule: rent.id, current: rent.text }),
    ).toMatch(/a schedule's/);
    expect(
      await refused(DELETE, { rule: "no-such-rule", current: "x" }),
    ).toMatch(/not-found/);
  });
});

it("logs each change with the rule's id, and nothing it says", async () => {
  const { id } = await ruleOf("Kiosk");
  const lines = logLines(t.server.stderr());
  expect(lines).toContainEqual(
    expect.objectContaining({ event: "write", tool: CREATE, ids: [id] }),
  );
  const text = loggedText(t.server.stderr());
  for (const said of ["Kiosk", "Bakery", "Delivery", "#out", "payee is"]) {
    expect(text).not.toContain(said);
  }
  expect(leakedSecrets(text, [userT.apiKey])).toEqual([]);
});
