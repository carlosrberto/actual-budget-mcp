import { describe, expect, it } from "vitest";
import {
  automationFrom,
  automationId,
  automationLines,
  isOver,
  kindOf,
  mayHoldAutomations,
  refillTerms,
  type StoredAutomation,
  storedFrom,
  termsOf,
} from "./automation-terms.js";
import type { AutomationTerms } from "./types.js";

const FIXED: StoredAutomation = {
  directive: "template",
  type: "periodic",
  amount: 12.34,
  period: { period: "month", amount: 1 },
  starting: "2026-12-01",
  priority: 1,
};
const BY: StoredAutomation = {
  directive: "template",
  type: "by",
  amount: 1200,
  month: "2027-12",
  priority: 1,
};
const COVER: StoredAutomation = {
  directive: "template",
  type: "schedule",
  scheduleId: "s1",
  name: "Rent",
  priority: 1,
};

const TERMS: readonly AutomationTerms[] = [
  {
    kind: "fixed-amount",
    amount: 1999,
    every: 2,
    unit: "week",
    starting: "2026-12-07",
  },
  { kind: "save-by-date", amount: 5, month: "2027-12", everyMonths: null },
  { kind: "save-by-date", amount: 5, month: "2027-12", everyMonths: 5 },
  { kind: "save-by-date", amount: 5, month: "2027-12", everyMonths: 24 },
  { kind: "cover-schedule", scheduleId: "s1", whenDue: true },
  { kind: "cover-schedule", scheduleId: "s1", whenDue: false },
];

it.each(TERMS)("says back what it stores: %j", (terms) => {
  const stored = storedFrom(terms, 1, "Rent");
  expect(stored).toHaveLength(1);
  expect(termsOf(stored[0] ?? {})).toEqual(terms);
});

it("stores a yearly one as Actual's form does", () => {
  expect(storedFrom(TERMS[3] as AutomationTerms, 2, null)).toEqual([
    {
      directive: "template",
      type: "by",
      amount: 0.05,
      month: "2027-12",
      annual: true,
      repeat: 2,
      priority: 2,
    },
  ]);
});

describe("a refill", () => {
  const [LIMIT = {}, REFILL = {}] = storedFrom(
    { kind: "refill-up-to", amount: 5, weeksFrom: null, keepExcess: true },
    3,
    null,
  );

  it("is stored in two, as Actual's forms do", () => {
    expect([LIMIT, REFILL]).toEqual([
      {
        directive: "template",
        type: "limit",
        amount: 0.05,
        period: "monthly",
        hold: true,
        priority: null,
      },
      { directive: "template", type: "refill", priority: 3 },
    ]);
  });

  it.each([
    [null, true],
    [null, false],
    ["2027-01-02", true],
    ["2027-01-02", false],
  ] as const)("says back what it stores: %s, %s", (weeksFrom, keepExcess) => {
    const terms = {
      kind: "refill-up-to",
      amount: 40050,
      weeksFrom,
      keepExcess,
    } as const;
    const [limit = {}, refill = {}] = storedFrom(terms, 1, null);
    expect(refillTerms(limit, refill)).toEqual(terms);
  });

  it("takes out what is over when Actual stores no `hold`, as Actual does", () => {
    expect(refillTerms({ ...LIMIT, hold: undefined }, REFILL)).toMatchObject({
      keepExcess: false,
    });
  });

  it("has no use for a day the app left in one by the month", () => {
    expect(refillTerms({ ...LIMIT, start: "2027-01-02" }, REFILL)).toEqual(
      refillTerms(LIMIT, REFILL),
    );
  });

  it.each<[string, StoredAutomation, StoredAutomation]>([
    ["a field more in the limit", { more: 1 }, {}],
    ["a field more in the refill", {}, { more: 1 }],
    ["an amount by the day", { period: "daily" }, {}],
    ["weeks from no day", { period: "weekly" }, {}],
    ["weeks from no real day", { period: "weekly", start: "2027-02-30" }, {}],
    ["no amount", { amount: undefined }, {}],
    ["another `hold`", { hold: "yes" }, {}],
    ["a refill that Actual never runs", {}, { priority: null }],
    ["a limit of another directive", { directive: "goal" }, {}],
  ])("isn't one with %s", (_, limit, refill) => {
    expect(
      refillTerms({ ...LIMIT, ...limit }, { ...REFILL, ...refill }),
    ).toBeNull();
  });
});

describe("termsOf", () => {
  it.each<[string, StoredAutomation, object]>([
    ["cents of a decimal amount", { ...FIXED, amount: 0.29 }, { amount: 29 }],
    ["yearly with no count", { ...BY, annual: true }, { everyMonths: 12 }],
    [
      "not annual, with no count",
      { ...BY, annual: false },
      { everyMonths: null },
    ],
    ["a schedule with no mode", COVER, { whenDue: false }],
    ["a note beside", { ...FIXED, description: "x" }, { amount: 1234 }],
    [
      "a field left undefined",
      { ...BY, repeat: undefined },
      { everyMonths: null },
    ],
  ])("reads %s", (_, stored, terms) => {
    expect(termsOf(stored)).toMatchObject(terms);
  });

  it.each<[string, StoredAutomation]>([
    ["a field it doesn't know", { ...FIXED, limit: { amount: 5 } }],
    [
      "a field more in the period",
      { ...FIXED, period: { period: "month", amount: 1, on: 3 } },
    ],
    ["another period", { ...FIXED, period: { period: "decade", amount: 1 } }],
    ["no whole count", { ...FIXED, period: { period: "month", amount: 1.5 } }],
    ["no amount", { ...FIXED, amount: "5" }],
    ["no real day", { ...FIXED, starting: "2026-02-31" }],
    ["no real month", { ...BY, month: "2027-13" }],
    ["a repeat of 0", { ...BY, repeat: 0 }],
    ["an adjusted schedule", { ...COVER, adjustment: 5 }],
    ["a schedule by its name alone", { ...COVER, scheduleId: undefined }],
    ["early spending", { ...BY, type: "spend", from: "2027-01" }],
    ["another type", { type: "average", numMonths: 3 }],
    ["a limit alone", { type: "limit", amount: 5, period: "monthly" }],
    ["a refill alone", { type: "refill", priority: 1 }],
    ["a type of Object's", { type: "constructor" }],
  ])("doesn't say what it can't with %s", (_, stored) => {
    expect(termsOf(stored)).toBeNull();
  });
});

it("names each type by Actual's form, and one it doesn't know so", () => {
  expect(kindOf(FIXED)).toBe("fixed-amount");
  expect(kindOf({ type: "spend" })).toBe("save-by-date");
  for (const type of ["toString", "future", 5, undefined]) {
    expect(kindOf({ type })).toBe("unknown");
  }
});

it("gives one an id of all that is stored", () => {
  expect(automationId(FIXED)).toMatch(/^fixed-amount-[0-9a-f]{12}$/);
  // Worked out apart: a call may say an id that an older version gave.
  expect(automationId({ type: "refill", priority: 1 })).toBe(
    "refill-to-cap-4ba5a77eb002",
  );
  expect(automationId({ ...FIXED })).toBe(automationId(FIXED));
  expect(automationId({ ...FIXED, description: "x" })).not.toBe(
    automationId(FIXED),
  );
});

it("keeps what is stored beside what it says", () => {
  const odd = { type: "future", priority: "high", description: "why" };
  expect(automationFrom(odd, null)).toEqual({
    id: automationId(odd),
    kind: "unknown",
    terms: null,
    priority: null,
    note: "why",
    stored: odd,
    amount: null,
  });
});

it("is over once its month has passed, unless it repeats", () => {
  const once = { type: "by", amount: 5, month: "2027-12" };
  expect(isOver(once, "2027-12")).toBe(false);
  expect(isOver(once, "2028-01")).toBe(true);
  expect(isOver({ ...once, type: "spend" }, "2028-01")).toBe(true);
  for (const more of [{ repeat: 1 }, { annual: true }, { type: "goal" }]) {
    expect(isOver({ ...once, ...more }, "2028-01")).toBe(false);
  }
});

it("finds the lines of a note that Actual reads", () => {
  const note =
    "Food\n  #template 30\nsee #goal 100\n#templates\n#cleanup source";
  expect(automationLines(note)).toEqual([
    "#template 30",
    "#goal 100",
    "#templates",
  ]);
  expect(automationLines("nothing # here")).toEqual([]);
  expect(mayHoldAutomations("#TEMPLATE 30")).toBe(true);
  expect(mayHoldAutomations("#cleanup source")).toBe(true);
  expect(mayHoldAutomations("a template")).toBe(false);
});
