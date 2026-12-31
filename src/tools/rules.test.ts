// The tools of rules, over a fake budget: what a call asks the adapter for, and
// what the answer shows.

import { describe, expect, it } from "vitest";
import type { BudgetFormat, Rule, RuleParts } from "../actual/index.js";
import { USD } from "../testing/budget.js";
import { RULE, setup } from "../testing/change-tool.js";
import { MAX_CHARS } from "./answer-size.js";
import { createRule } from "./create-rule.js";
import { deleteRule } from "./delete-rule.js";
import { describeRules } from "./list-rules.js";
import { updateRule } from "./update-rule.js";

const CATEGORIZE = { does: "set-category", value: "food" };
const PAGE = { limit: 50, offset: 0 };

describe("create_rule", () => {
  it("asks for ids and cents, and among the other rules if not said", async () => {
    const { call, newRules } = setup(createRule);
    const answer = await call({
      conditions: [
        { field: "payee", op: "oneOf", value: ["café olé", "p1"] },
        { field: "importedPayee", op: "contains", value: "Food" },
        { field: "category", op: "is", value: null },
        { field: "amount", op: "gt", value: "12.5", direction: "out" },
        { field: "amount", op: "isBetween", value: ["-3", "0"] },
      ],
      actions: [CATEGORIZE, { does: "append-notes", value: "Food" }],
    });
    expect(answer).toMatchObject({
      created: true,
      mayStop: [{ id: RULE.id, text: RULE.text, schedule: null }],
    });
    const none = { direction: null };
    expect(newRules).toEqual([
      {
        stage: "default",
        conditionsOp: "and",
        conditions: [
          { field: "payee", op: "oneOf", value: ["p2", "p1"], ...none },
          { field: "importedPayee", op: "contains", value: "Food", ...none },
          { field: "category", op: "is", value: null, ...none },
          { field: "amount", op: "gt", value: 1250, direction: "out" },
          { field: "amount", op: "isBetween", value: [-300, 0], ...none },
        ],
        actions: [CATEGORIZE, { does: "append-notes", value: "Food" }],
      },
    ]);
  });

  it.each([
    [{ field: "payee", op: "is", value: "Cafe Ole" }, "not-found", /Café Olé/],
    [
      { field: "payee", op: "is", value: ["p1"] },
      "invalid-request",
      /one value/,
    ],
    [{ field: "payee", op: "oneOf", value: "p1" }, "invalid-request", /a list/],
    [
      { field: "payee", op: "contains", value: "p1" },
      "invalid-request",
      /takes is, isNot/,
    ],
    [{ field: "account", op: "is", value: null }, "invalid-request", /null/],
    [
      { field: "notes", op: "is", value: "x", direction: "in" },
      "invalid-request",
      /for an amount alone/,
    ],
    [
      { field: "amount", op: "is", value: "$5" },
      "invalid-request",
      /as digits/,
    ],
    [
      { field: "amount", op: "isBetween", value: ["5"] },
      "invalid-request",
      /two amounts/,
    ],
  ])("refuses %j", async (condition, code, why) => {
    const { refused, newRules } = setup(createRule);
    const failure = await refused({
      conditions: [condition],
      actions: [CATEGORIZE],
    });
    expect(failure.code).toBe(code);
    expect(failure.message).toMatch(why);
    expect(newRules).toEqual([]);
  });
});

it("update_rule asks for what is said alone, and shows both", async () => {
  const { call, changedRules } = setup(updateRule);
  const asked = { rule: RULE.id, current: RULE.text };
  const answer = await call({ ...asked, changes: { stage: "post" } });
  expect(changedRules).toEqual([
    { ruleId: RULE.id, current: RULE.text, to: { stage: "post" } },
  ]);
  expect(answer).toMatchObject({
    changed: true,
    previous: { stage: "default" },
    rule: { stage: "post", actions: [CATEGORIZE] },
  });
});

it("update_rule takes back the decimals that a rule has and its currency hasn't", async () => {
  const conditions = [
    { field: "amount", op: "gt", value: 1250, direction: "out" } as const,
  ];
  const yen: BudgetFormat = {
    ...USD,
    currency: { code: "JPY", symbol: "¥", decimalPlaces: 0 },
  };
  const rule: Rule = {
    ...RULE,
    parts: { ...(RULE.parts as RuleParts), conditions },
  };
  const { call, refused, changedRules } = setup(updateRule, {
    format: async () => yen,
    rules: async () => [rule],
  });
  const [shown] = describeRules([rule], [], PAGE).rules;
  const asked = { rule: RULE.id, current: RULE.text };
  await call({ ...asked, changes: { conditions: shown?.conditions } });
  expect(changedRules[0]?.to).toEqual({ conditions });
  const other = { field: "amount", op: "gt", value: "12.51", direction: "out" };
  const failure = await refused({ ...asked, changes: { conditions: [other] } });
  expect(failure.message).toMatch(/no decimals/);
});

it("delete_rule says there was none when it was deleted already", async () => {
  const { call } = setup(deleteRule, {
    deleteRule: async () => ({ changed: false, rule: null }),
  });
  expect(await call({ rule: RULE.id, current: RULE.text })).toEqual({
    deleted: false,
    rule: null,
  });
});

describe("list_rules", () => {
  it("gives no parts of one that is read-only", () => {
    const rent: Rule = {
      ...RULE,
      readOnly: "schedule",
      schedule: { id: "s", name: "Rent" },
    };
    const [shown] = describeRules([rent], [], PAGE).rules;
    expect(shown).toMatchObject({
      text: RULE.text,
      stage: null,
      conditions: null,
      actions: null,
      schedule: { name: "Rent" },
      names: [{ name: "Corner Market" }, { name: "Food" }],
    });
  });

  it("ends a page that gets too long, and goes on from there", () => {
    const long = (length: number): Rule => ({
      ...RULE,
      text: "x".repeat(length),
    });
    const rules = [long(MAX_CHARS + 1), long(MAX_CHARS / 2), long(10)];
    const from = (offset: number) => {
      const { rules: listed, nextOffset } = describeRules(rules, [], {
        ...PAGE,
        offset,
      });
      return [listed.length, nextOffset];
    };
    expect(from(0)).toEqual([1, 1]);
    expect(from(1)).toEqual([2, null]);
    expect(from(3)).toEqual([0, null]);
  });
});
