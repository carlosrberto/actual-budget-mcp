import { describe, expect, it } from "vitest";
import { USD } from "../testing/budget.js";
import {
  hasParts,
  nearlySameWhen,
  partsFrom,
  type StoredPart,
  type StoredRule,
  sameWhen,
  scheduleIdOf,
  storedFromParts,
  storedWith,
} from "./rule-terms.js";
import { namedIn, type RuleNames, ruleText } from "./rule-text.js";
import type { RuleParts } from "./types.js";

const CATEGORIZE: StoredPart = { op: "set", field: "category", value: "food" };
const rule = (
  conditions: readonly StoredPart[],
  actions: readonly StoredPart[] = [CATEGORIZE],
  more: Partial<StoredRule> = {},
): StoredRule => ({
  id: "r",
  stage: null,
  conditionsOp: "and",
  conditions,
  actions,
  ...more,
});

const NAMES: RuleNames = {
  items: {
    payee: [
      { id: "p1", name: "Bakery" },
      { id: "p2", name: "Kiosk" },
      { id: "p3", name: "Kiosk" },
    ],
    account: [{ id: "checking", name: "Checking" }],
    category: [{ id: "food", name: "Food" }],
    "category group": [{ id: "daily", name: "Daily" }],
  },
  format: USD,
};

const is = (field: string, value: unknown): StoredPart => ({
  field,
  op: "is",
  value,
});

describe("what a stored rule says", () => {
  it.each<[string, StoredPart]>([
    ["a payee", is("payee", "p1")],
    ["no category", is("category", null)],
    ["several accounts", { field: "account", op: "oneOf", value: ["a", "b"] }],
    [
      "what the bank gave",
      { field: "imported_payee", op: "contains", value: "x" },
    ],
    ["money out", { ...is("amount", 1200), options: { outflow: true } }],
    [
      "two amounts",
      { field: "amount", op: "isbetween", value: { num1: 1, num2: 2 } },
    ],
    ["no notes", is("notes", "")],
  ])("is written back as it was: %s", (_, condition) => {
    const { id: _id, ...stored } = rule([condition], undefined, {
      stage: "post",
    });
    const parts = partsFrom(rule([condition], undefined, { stage: "post" }));
    expect(parts && storedFromParts(parts)).toEqual(stored);
  });

  it.each<[string, StoredPart[], StoredPart[]?]>([
    ["a regular expression", [{ field: "notes", op: "matches", value: "x" }]],
    ["tags", [{ field: "notes", op: "hasTags", value: "#x" }]],
    ["a date", [is("date", "2026-12-01")]],
    ["text looked for in an id", [{ ...is("payee", "x"), op: "contains" }]],
    ["an account that is none", [is("account", null)]],
    ["an option nobody knows", [{ ...is("notes", "x"), options: { new: 1 } }]],
    [
      "both directions",
      [{ ...is("amount", 1), options: { inflow: true, outflow: true } }],
    ],
    ["part of a cent", [is("amount", 1.5)]],
    [
      "a part of a split",
      [is("payee", "p1")],
      [{ ...CATEGORIZE, options: { splitIndex: 1 } }],
    ],
    [
      "a template",
      [is("payee", "p1")],
      [{ op: "set", field: "notes", value: "", options: { template: "x" } }],
    ],
    [
      "a payee by its name",
      [is("payee", "p1")],
      [{ op: "set", field: "payee_name", value: "x" }],
    ],
    ["deleting", [is("payee", "p1")], [{ op: "delete-transaction" }]],
    ["no category", [is("payee", "p1")], [{ ...CATEGORIZE, value: null }]],
  ])("can't be written here: %s", (_, conditions, actions) => {
    expect(partsFrom(rule(conditions, actions))).toBeNull();
  });

  it("keeps what isn't changed as Actual has it", () => {
    const conditions = [{ ...is("payee", "p1"), type: "id" }];
    const actions = [{ ...CATEGORIZE, options: { splitIndex: 0 } }];
    const stored = rule(conditions, actions, { stage: "pre" });
    expect(partsFrom(stored)).not.toBeNull();
    const changed = storedWith(stored, { stage: "default" });
    expect(changed).toMatchObject({ stage: null, conditions, actions });
    expect(changed.conditions).toBe(stored.conditions);
  });
});

describe("two rules for the same transactions", () => {
  const parts = (more: Partial<StoredRule>): RuleParts => {
    const found = partsFrom(
      rule([is("payee", "p1"), is("notes", "Tea")], undefined, more),
    );
    if (found === null) throw new Error("not one of ours");
    return found;
  };
  const one = parts({});

  it.each<[string, Partial<StoredRule>, boolean]>([
    [
      "in another order and case",
      { conditions: [is("notes", "TEA"), is("payee", "p1")] },
      true,
    ],
    ["with another stage", { stage: "pre" }, false],
    ["that need any", { conditionsOp: "or" }, false],
    ["with one less", { conditions: [is("payee", "p1")] }, false],
    [
      "with an id in another case",
      { conditions: [is("payee", "P1"), is("notes", "Tea")] },
      false,
    ],
  ])("%s", (_, more, same) => {
    expect(sameWhen(one, parts(more))).toBe(same);
  });

  it("takes any and all of one condition for the same", () => {
    const conditions = [is("payee", "p1")];
    expect(
      sameWhen(
        parts({ conditions }),
        parts({ conditions, conditionsOp: "or" }),
      ),
    ).toBe(true);
  });

  const list = (field: string, op: string, ...value: string[]) => ({
    field,
    op,
    value,
  });
  it.each<[string, StoredPart, StoredPart, boolean, boolean]>([
    ["one payee", list("payee", "oneOf", "p1"), is("payee", "p1"), true, true],
    [
      "one payee twice, as a merge leaves it",
      list("payee", "oneOf", "p1", "p1"),
      is("payee", "p1"),
      true,
      true,
    ],
    [
      "one text in two cases",
      list("imported_payee", "oneOf", "TEA", "tea"),
      is("imported_payee", "Tea"),
      true,
      true,
    ],
    [
      "two payees",
      list("payee", "oneOf", "p1", "p2"),
      is("payee", "p1"),
      false,
      false,
    ],
    [
      "none of one account, which each has",
      list("account", "notOneOf", "a"),
      { ...is("account", "a"), op: "isNot" },
      true,
      true,
    ],
    [
      // With no payee, `isNot` holds and `notOneOf` doesn't.
      "none of one payee",
      list("payee", "notOneOf", "p1"),
      { ...is("payee", "p1"), op: "isNot" },
      false,
      true,
    ],
  ])("reads a list of %s", (_, one, other, same, nearly) => {
    const [a, b] = [one, other].map((part) => parts({ conditions: [part] }));
    if (a === undefined || b === undefined) throw new Error("two");
    expect([sameWhen(a, b), nearlySameWhen(a, b)]).toEqual([same, nearly]);
  });

  it("tells a rule asked with a list from one with its value", () => {
    const asked = parts({ conditions: [list("payee", "oneOf", "p1")] });
    const { conditions } = parts({ conditions: [is("payee", "p1")] });
    expect(hasParts(asked, { conditions })).toBe(false);
  });
});

describe("a rule's line", () => {
  const line = (...asked: Parameters<typeof rule>) =>
    ruleText(rule(...asked), NAMES);

  it("tells apart what has one name, and what is gone", () => {
    expect(line([is("payee", "p2")])).toBe(
      'If payee is "Kiosk" (p2): set the category to "Food".',
    );
    expect(line([is("payee", "p9")])).toContain('a deleted payee ("p9")');
  });

  it("says the cents that the budget's format hides", () => {
    const hiding = { ...NAMES, format: { ...USD, hideFraction: true } };
    const of = (cents: number) => ruleText(rule([is("amount", cents)]), hiding);
    expect(of(1200)).toContain("amount is +$12 (");
    expect(of(1250)).toContain("amount is +$12.50 (");
  });

  const between = (num1: number, num2: number) => ({ num1, num2 });
  const AMOUNTS: [string, unknown, string][] = [
    ["is", 5000, "is +$50.00 (money in)"],
    ["is", -5000, "is -$50.00 (money out)"],
    ["is", 0, "is $0.00 (neither in nor out)"],
    ["isapprox", 5000, "is about +$50.00 (money in)"],
    ["isapprox", -5000, "is about -$50.00 (money out)"],
    ["gt", 5000, "is more than +$50.00 (money in)"],
    [
      "gt",
      -5000,
      "is more than -$50.00 (money out of less than $50.00, or any money in)",
    ],
    ["gt", 0, "is more than $0.00 (money in)"],
    ["gte", 5000, "is at least +$50.00 (money in)"],
    [
      "gte",
      -5000,
      "is at least -$50.00 (money out of at most $50.00, or any money in)",
    ],
    ["gte", 0, "is at least $0.00 (money in, or 0)"],
    [
      "lt",
      5000,
      "is less than +$50.00 (any money out, or money in of less than $50.00)",
    ],
    ["lt", -5000, "is less than -$50.00 (money out)"],
    ["lt", 0, "is less than $0.00 (money out)"],
    [
      "lte",
      5000,
      "is at most +$50.00 (any money out, or money in of at most $50.00)",
    ],
    ["lte", -5000, "is at most -$50.00 (money out)"],
    ["lte", 0, "is at most $0.00 (money out, or 0)"],
    [
      "isbetween",
      between(1000, 5000),
      "is between +$10.00 and +$50.00 (money in)",
    ],
    [
      "isbetween",
      between(-1000, -5000),
      "is between -$10.00 and -$50.00 (money out)",
    ],
    [
      "isbetween",
      between(5000, -1000),
      "is between +$50.00 and -$10.00 (money out of at most $10.00, or money in of at most $50.00)",
    ],
  ];
  it.each(AMOUNTS)(
    "says which way the money goes: %s %j",
    (op, value, said) => {
      expect(line([{ field: "amount", op, value }])).toBe(
        `If amount ${said}: set the category to "Food".`,
      );
    },
  );

  it("is another one for each amount, with a direction or without", () => {
    const lines = AMOUNTS.flatMap(([op, value]) =>
      [undefined, { inflow: true }, { outflow: true }].map((options) =>
        line([{ field: "amount", op, value, ...(options && { options }) }]),
      ),
    );
    expect(new Set(lines).size).toBe(lines.length);
  });

  it("cuts a long list or text, and still tells two apart", () => {
    const many = (last: string) =>
      line([
        {
          field: "imported_payee",
          op: "oneOf",
          value: [...Array.from({ length: 300 }, (_, i) => `shop ${i}`), last],
        },
      ]);
    expect(many("a").length).toBeLessThan(400);
    expect(many("a")).toContain("and 291 more");
    expect(many("a")).not.toBe(many("b"));
    const long = (end: string) =>
      line(
        [is("notes", "x")],
        [{ op: "append-notes", value: "y".repeat(400) + end }],
      );
    expect(long("a").length).toBeLessThan(400);
    expect(long("a")).not.toBe(long("b"));
  });

  it("says what it can't write as Actual has it", () => {
    const text = line(
      [{ field: "category_group", op: "is", value: "daily" }],
      [
        { op: "set", field: "notes", value: "", options: { formula: "=1" } },
        { op: "link-schedule", value: "s1" },
        { op: "delete-transaction" },
      ],
      { conditionsOp: "or" },
    );
    expect(text).toBe(
      'If category_group is "Daily": set notes "" with {"formula":"=1"}; link it to the schedule "s1"; delete the transaction.'.replace(
        "set notes",
        "notes set",
      ),
    );
  });

  it("names each thing it has the id of, once", () => {
    const stored = rule([
      { field: "payee", op: "oneOf", value: ["p1", "p9"] },
      is("payee", "p1"),
      { field: "payee", op: "contains", value: "p2" },
    ]);
    expect(namedIn(stored, NAMES)).toEqual([
      { kind: "payee", id: "p1", name: "Bakery" },
      { kind: "payee", id: "p9", name: null },
      { kind: "category", id: "food", name: "Food" },
    ]);
  });
});

it("knows a schedule's rule by its action", () => {
  const link = { op: "link-schedule", value: "s1" };
  expect(scheduleIdOf(rule([], [CATEGORIZE, link]))).toBe("s1");
  expect(scheduleIdOf(rule([]))).toBeNull();
});
