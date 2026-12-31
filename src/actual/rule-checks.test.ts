import { describe, expect, it } from "vitest";
import { ACCOUNTS, PAYEES } from "../testing/budget.js";
import { RULE } from "../testing/change-tool.js";
import {
  checkNewRule,
  checkRuleRemoval,
  checkRuleUpdate,
  rulesMissing,
} from "./rule-checks.js";
import type { Rule, RuleParts } from "./types.js";

const BUDGET = {
  accounts: ACCOUNTS,
  categoryIds: new Set(["food", "clubs"]),
  payees: PAYEES,
};
const PARTS = RULE.parts as RuleParts;
const OF_P2: RuleParts = {
  ...PARTS,
  conditions: [{ field: "payee", op: "is", value: "p2", direction: null }],
};
const SCHEDULE_S: Rule = {
  ...RULE,
  id: "s",
  readOnly: "schedule",
  schedule: { id: "rent", name: "Rent" },
};
const SPLIT: Rule = { ...RULE, id: "x", readOnly: "unsupported", parts: null };
const RULES = [RULE, SCHEDULE_S, SPLIT];

const text = (value: string) =>
  ({ field: "notes", op: "contains", value, direction: null }) as const;
const cents = (value: number, direction: "in" | "out" | null) =>
  ({ field: "amount", op: "is", value, direction }) as const;

describe("a new rule", () => {
  const add = (more: Partial<RuleParts>, rules: readonly Rule[] = RULES) =>
    checkNewRule({ ...OF_P2, ...more }, rules, BUDGET);

  it("is added, or is the one that says the same", () => {
    expect(add({})).toBeNull();
    expect(checkNewRule(PARTS, RULES, BUDGET)).toBe(RULE.id);
    // A schedule's is never the one asked for.
    expect(checkNewRule(PARTS, [SCHEDULE_S], BUDGET)).toBeNull();
  });

  it("can add to what another with its conditions does", () => {
    const { conditions } = PARTS;
    const note = { does: "append-notes", value: "!" } as const;
    expect(add({ conditions, actions: [note] })).toBeNull();
    const other = { does: "set-category", value: "clubs" } as const;
    expect(() => add({ conditions, actions: [note, other] })).toThrow(
      /change that one instead/,
    );
    expect(add({ conditions, actions: [other], stage: "post" })).toBeNull();
    // The same payee, as a list of one.
    const list = [
      { field: "payee", op: "oneOf", value: ["p1"], direction: null } as const,
    ];
    expect(() => add({ conditions: list, actions: [other] })).toThrow(
      /change that one instead/,
    );
  });

  it.each(["notes", "importedPayee"] as const)(
    "can ask for some text in %s, and not for none",
    (field) => {
      const empty = (op: "is" | "isNot") =>
        add({ conditions: [{ field, op, value: "", direction: null }] });
      expect(() => empty("is")).toThrow(/fits every transaction that has none/);
      expect(empty("isNot")).toBeNull();
    },
  );

  it.each<[string, Partial<RuleParts>, RegExp]>([
    ["no condition", { conditions: [] }, /1 to 20 conditions/],
    ["no action", { actions: [] }, /1 to 10 actions/],
    ["empty text to look for", { conditions: [text("")] }, /needs some text/],
    ["long text", { conditions: [text("x".repeat(501))] }, /500 characters/],
    ["a sign and a direction", { conditions: [cents(-1, "out")] }, /no sign/],
    ["a huge amount", { conditions: [cents(1e13, null)] }, /too large/],
    [
      "an empty list",
      {
        conditions: [
          { field: "payee", op: "oneOf", value: [], direction: null },
        ],
      },
      /1 to 50 values/,
    ],
    [
      "an unknown account",
      {
        conditions: [
          { field: "account", op: "is", value: "none", direction: null },
        ],
      },
      /No account/,
    ],
    [
      "an unknown payee to set",
      { actions: [{ does: "set-payee", value: "none" }] },
      /No payee/,
    ],
    [
      "an account's payee to set",
      { actions: [{ does: "set-payee", value: "p3" }] },
      /half a transfer/,
    ],
    [
      "an unknown category to set",
      { actions: [{ does: "set-category", value: "none" }] },
      /No category/,
    ],
    [
      "empty notes",
      { actions: [{ does: "set-notes", value: "" }] },
      /which text/,
    ],
  ])("is refused with %s", (_, more, why) => {
    expect(() => add(more)).toThrow(why);
  });

  it("can have an account's payee in a condition", () => {
    const conditions = [
      { field: "payee", op: "is", value: "p3", direction: null } as const,
    ];
    expect(add({ conditions })).toBeNull();
  });
});

describe("a change of a rule", () => {
  const change = (
    to: Partial<RuleParts>,
    { id = RULE.id, current = RULE.text, rules = RULES } = {},
  ) => checkRuleUpdate({ ruleId: id, current, to }, rules, BUDGET);

  it("is so already whatever `current` says, as in a repeat", () => {
    expect(change({ stage: "pre" })).toBe(true);
    expect(change({ stage: "default" }, { current: "as it was" })).toBe(false);
    expect(() => change({ stage: "pre" }, { current: "as it was" })).toThrow(
      /has changed since/,
    );
  });

  it("doesn't look at what it leaves: a category there may be gone", () => {
    const gone: Rule = {
      ...RULE,
      parts: { ...PARTS, actions: [{ does: "set-category", value: "gone" }] },
    };
    expect(change({ stage: "pre" }, { rules: [gone] })).toBe(true);
    // Nor at a text it asks for that is none, made in Actual.
    const conditions = [
      { field: "notes", op: "is", value: "", direction: null } as const,
    ];
    const none: Rule = { ...RULE, parts: { ...PARTS, conditions } };
    expect(change({ stage: "pre" }, { rules: [none] })).toBe(true);
  });

  it("isn't made the same as another, nor against it", () => {
    const rules = [RULE, { ...RULE, id: "other", parts: OF_P2 }];
    const { conditions } = OF_P2;
    expect(() => change({ conditions }, { rules })).toThrow(/delete this one/);
    const actions = [{ does: "set-category", value: "clubs" } as const];
    expect(() => change({ conditions, actions }, { rules })).toThrow(
      /change that one instead/,
    );
  });

  it("is refused for a schedule's, one it would spoil, or none", () => {
    const stage = "pre";
    expect(() => change({ stage }, { id: "s" })).toThrow(/a schedule's/);
    expect(() => change({ stage }, { id: "x" })).toThrow(/would lose it/);
    expect(() => change({ stage }, { id: "y" })).toThrow(/No rule/);
    expect(() => change({})).toThrow(/what to change/);
  });
});

describe("the rules that one replacing a payee may stop", () => {
  const TO_P2: Rule = {
    ...RULE,
    id: "replaces",
    parts: { ...PARTS, actions: [{ does: "set-payee", value: "p2" }] },
  };
  const known = (rule: Rule, value: unknown, stage: string | null = null) => ({
    rule,
    stored: {
      id: rule.id,
      stage,
      conditionsOp: "and",
      conditions: [{ field: "payee", op: "is", value }],
      actions: [],
    },
  });

  it("are those of that payee, a schedule's too, that may run after", () => {
    const others = [
      known(TO_P2, "p1"),
      known(RULE, "p1"),
      known(SCHEDULE_S, "p1"),
      known({ ...RULE, id: "of-p2" }, "p2"),
      known({ ...RULE, id: "before" }, "p1", "pre"),
    ];
    expect(rulesMissing(TO_P2, others)).toEqual([RULE, SCHEDULE_S]);
    expect(rulesMissing(RULE, others)).toEqual([]);
  });

  it("are none when it gives the payee there is", () => {
    const actions = [{ does: "set-payee", value: "p1" } as const];
    const same = { ...TO_P2, parts: { ...PARTS, actions } };
    expect(rulesMissing(same, [known(RULE, "p1")])).toEqual([]);
  });
});

it("deletes one that can't be changed, and never a schedule's", () => {
  const remove = (ruleId: string, current = RULE.text) =>
    checkRuleRemoval({ ruleId, current }, RULES);
  expect(remove("x")).toBe(SPLIT);
  expect(() => remove("x", "else")).toThrow(/has changed since/);
  expect(() => remove("s")).toThrow(/a schedule's/);
});
