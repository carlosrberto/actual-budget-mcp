import { describe, expect, it } from "vitest";
import {
  automationsIn,
  hasIds,
  idsOf,
  withoutAutomation,
} from "./automation-list.js";
import {
  automationFrom,
  automationId,
  type StoredAutomation,
} from "./automation-terms.js";

const LIMIT: StoredAutomation = {
  directive: "template",
  type: "limit",
  amount: 100,
  period: "monthly",
  hold: false,
  priority: null,
};
const REFILL: StoredAutomation = {
  directive: "template",
  type: "refill",
  priority: 1,
};
const ODD: StoredAutomation = { type: "future", deep: { a: [1] } };
const GOAL: StoredAutomation = { directive: "goal", type: "goal", amount: 9 };

const kinds = (list: readonly StoredAutomation[]) =>
  automationsIn(list, null).map(({ kind }) => kind);

it("says each template alone as it is, when there is no refill", () => {
  const list = [ODD, GOAL, LIMIT];
  expect(automationsIn(list, { amount: 7, parts: [3, 0, 4] })).toEqual([
    automationFrom(ODD, 3),
    automationFrom(GOAL, 0),
    automationFrom(LIMIT, 4),
  ]);
  expect(automationsIn(list, null).map(({ amount }) => amount)).toEqual([
    null,
    null,
    null,
  ]);
});

it("says a limit and its refill as one, where the refill is", () => {
  expect(kinds([LIMIT, REFILL])).toEqual(["refill-up-to"]);
  expect(kinds([LIMIT, ODD, REFILL, GOAL])).toEqual([
    "unknown",
    "refill-up-to",
    "long-term-goal",
  ]);
  expect(kinds([REFILL, ODD, LIMIT])).toEqual(["refill-up-to", "unknown"]);
  expect(automationsIn([REFILL, LIMIT], null)).toMatchObject([
    {
      terms: { amount: 10000, weeksFrom: null, keepExcess: false },
      priority: 1,
      note: null,
      stored: { limit: LIMIT, refill: REFILL },
      amount: null,
    },
  ]);
});

it("has the notes of both", () => {
  const noted = (limit: object, refill: object) =>
    automationsIn(
      [
        { ...LIMIT, ...limit },
        { ...REFILL, ...refill },
      ],
      null,
    )[0]?.note;
  expect(noted({ description: "a" }, {})).toBe("a");
  expect(noted({}, { description: "b" })).toBe("b");
  expect(noted({ description: "a" }, { description: "b" })).toBe("a\nb");
  expect(noted({ description: "a" }, { description: "a" })).toBe("a");
});

it("gives it an id of all that is stored of both, wherever they are", () => {
  const [id] = idsOf([LIMIT, REFILL]);
  expect(id).toMatch(/^refill-up-to-[0-9a-f]{12}$/);
  expect(idsOf([REFILL, ODD, LIMIT])[0]).toBe(id);
  for (const list of [
    [{ ...LIMIT, hold: true }, REFILL],
    [{ ...LIMIT, start: "2027-01-02" }, REFILL],
    [LIMIT, { ...REFILL, priority: 2 }],
    [LIMIT, { ...REFILL, description: "x" }],
  ]) {
    expect(idsOf(list)).toHaveLength(1);
    expect(idsOf(list)[0]).not.toBe(id);
  }
});

it.each<[string, readonly StoredAutomation[]]>([
  ["a limit alone", [LIMIT, ODD]],
  ["a refill alone", [REFILL, ODD]],
  ["two refills", [LIMIT, REFILL, { ...REFILL, priority: 2 }]],
  ["two limits", [LIMIT, LIMIT, REFILL]],
  [
    "a limit inside another too",
    [LIMIT, REFILL, { type: "simple", limit: { amount: 5 } }],
  ],
  ["its limit inside another", [REFILL, { type: "simple", limit: {} }]],
  ["a limit by the day", [{ ...LIMIT, period: "daily" }, REFILL]],
  ["weeks from no day", [{ ...LIMIT, period: "weekly" }, REFILL]],
  ["a field it doesn't know", [{ ...LIMIT, more: 1 }, REFILL]],
])("says each apart, as stored, with %s", (_, list) => {
  expect(automationsIn(list, null)).toEqual(
    list.map((one) => automationFrom(one, null)),
  );
  expect(idsOf(list)).toEqual(list.map(automationId));
});

describe("a refill's amount", () => {
  it.each<[string, number, readonly number[], readonly number[]]>([
    ["is its part", 220, [0, 0, 220], [0, 220]],
    ["shares with the others", 220, [0, 60, 160], [60, 160]],
    ["is what it takes out", -50, [0, 0, 0], [0, -50]],
    ["is nothing", 0, [0, 0, 0], [0, 0]],
  ])("%s", (_, amount, parts, amounts) => {
    const said = automationsIn([LIMIT, ODD, REFILL], { amount, parts });
    expect(said.map((one) => one.amount)).toEqual(amounts);
  });
});

it("takes out both of a refill, and leaves the rest as it is stored", () => {
  const list = [LIMIT, ODD, REFILL, GOAL];
  expect(withoutAutomation(list, 1)).toEqual([ODD, GOAL]);
  expect(withoutAutomation(list, 0)).toEqual([LIMIT, REFILL, GOAL]);
  expect(withoutAutomation(list, 2)).toEqual([LIMIT, ODD, REFILL]);
  expect(withoutAutomation(list, 3)).toEqual(list);
});

it("knows a pair by the ids of its two as well", () => {
  const pair = [LIMIT, REFILL];
  expect(hasIds(pair, idsOf(pair))).toBe(true);
  expect(hasIds(pair, pair.map(automationId))).toBe(true);
  expect(hasIds(pair, [automationId(LIMIT)])).toBe(false);
  expect(hasIds([LIMIT], idsOf(pair))).toBe(false);
});
