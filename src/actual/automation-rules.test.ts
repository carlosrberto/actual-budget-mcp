import { describe, expect, it } from "vitest";
import { USD } from "../testing/budget.js";
import { month } from "../testing/months.js";
import { schedule } from "../testing/schedules.js";
import { idsOf } from "./automation-list.js";
import {
  type AutomationGround,
  checkAddition,
  checkApplying,
  checkAsPreviewed,
  checkRemoval,
  checkRoom,
  editableList,
  listFrom,
  MAX_APPLYING_REASON,
  newStored,
  type StoredCategory,
} from "./automation-rules.js";
import type { StoredAutomation } from "./automation-terms.js";
import { ActualError } from "./errors.js";
import type {
  AutomationProblem,
  AutomationsRehearsed,
  AutomationTerms,
  CategoryAutomations,
} from "./types.js";

const FIXED: AutomationTerms = {
  kind: "fixed-amount",
  amount: 40000,
  every: 1,
  unit: "month",
  starting: "2026-12-01",
};
const BY: AutomationTerms = {
  kind: "save-by-date",
  amount: 120000,
  month: "2027-12",
  everyMonths: 12,
};
const COVER: AutomationTerms = {
  kind: "cover-schedule",
  scheduleId: "s1",
  whenDue: false,
};
const REFILL: AutomationTerms = {
  kind: "refill-up-to",
  amount: 60000,
  weeksFrom: null,
  keepExcess: true,
};
const GROUND: AutomationGround = {
  income: false,
  tracking: false,
  schedule: null,
  today: "2026-12-22",
};
const ODD: StoredAutomation = { type: "future", deep: { a: [1] } };

function refusalOf(run: () => unknown): ActualError {
  try {
    run();
  } catch (thrown) {
    expect(thrown).toBeInstanceOf(ActualError);
    return thrown as ActualError;
  }
  throw new Error("not refused");
}

it("reads a stored list, and nothing else as one", () => {
  expect(listFrom(null)).toEqual([]);
  expect(listFrom("")).toEqual([]);
  expect(listFrom(JSON.stringify([ODD]))).toEqual([ODD]);
  for (const bad of ["{", "{}", "[1]", "[null]", "[[]]", 5]) {
    expect(listFrom(bad)).toBeNull();
  }
});

describe("editableList", () => {
  const category: StoredCategory = {
    categoryId: "food",
    income: false,
    managed: true,
    stored: [ODD],
    note: "",
  };
  it("is what is stored, whatever the notes say by now", () => {
    expect(editableList({ ...category, note: "#template 5" })).toEqual([ODD]);
  });
  it("is empty for one that only had notes once", () => {
    expect(editableList({ ...category, managed: false })).toEqual([]);
  });
  it.each<[string, StoredCategory | null, string, RegExp]>([
    ["no category", null, "not-found", /No category/],
    [
      "lines in the notes",
      { ...category, managed: false, note: "#Template 5" },
      "invalid-request",
      /moves them in Actual/,
    ],
    [
      "a clean-up in the notes",
      { ...category, managed: false, note: "#cleanup sink" },
      "invalid-request",
      /moves them/,
    ],
    [
      "a list that can't be read",
      { ...category, stored: null },
      "invalid-request",
      /can't be read/,
    ],
  ])("refuses %s", (_, given, code, why) => {
    const { code: said, reason } = refusalOf(() => editableList(given));
    expect(said).toBe(code);
    expect(reason).toMatch(why);
    // The longest that crosses from a worker (protocol.ts).
    expect(reason?.length).toBeLessThanOrEqual(300);
  });
});

describe("newStored", () => {
  it("has the app's priority, or that of those it must share one with", () => {
    expect(newStored(BY, [], GROUND)).toMatchObject([{ priority: 1 }]);
    const list = [
      { type: "periodic", priority: 5 },
      { type: "by", priority: 3 },
    ];
    expect(newStored(BY, list, GROUND)).toMatchObject([{ priority: 3 }]);
    expect(newStored(FIXED, list, GROUND)).toMatchObject([{ priority: 1 }]);
    expect(newStored(REFILL, list, GROUND)).toMatchObject([
      { type: "limit", priority: null },
      { type: "refill", priority: 1 },
    ]);
  });

  it("covers a schedule by its id and its name", () => {
    expect(
      newStored(COVER, [], { ...GROUND, schedule: schedule({ id: "s1" }) }),
    ).toMatchObject([{ scheduleId: "s1", name: "Rent", full: false }]);
  });

  it("takes income in a tracking budget, and a schedule that brings it", () => {
    const income = { ...GROUND, income: true, tracking: true };
    expect(newStored(FIXED, [], income)).toMatchObject([{ amount: 400 }]);
    const paid = schedule({ amount: { kind: "exact", from: 5, to: 5 } });
    const cover = { ...COVER, whenDue: true };
    expect(newStored(cover, [], { ...income, schedule: paid })).toMatchObject([
      { type: "schedule", full: true },
    ]);
  });

  it("takes out what is over with weeks that began by this month", () => {
    for (const weeksFrom of ["2026-12-31", "1976-12-01", null]) {
      const terms = { ...REFILL, weeksFrom, keepExcess: false };
      expect(newStored(terms, [], GROUND)).toMatchObject([{ hold: false }, {}]);
    }
    const later = { ...REFILL, weeksFrom: "2076-11-30" };
    expect(newStored(later, [], GROUND)).toMatchObject([{ hold: true }, {}]);
  });

  it.each<[string, AutomationTerms, Partial<AutomationGround>, RegExp]>([
    ["income of an envelope budget", FIXED, { income: true }, /To Budget/],
    ["no amount", { ...FIXED, amount: 0 }, {}, /more than 0/],
    ["a negative amount", { ...BY, amount: -1 }, {}, /more than 0/],
    ["part of a cent", { ...BY, amount: 0.5 }, {}, /more than 0/],
    ["too many", { ...FIXED, every: 1001 }, {}, /1 to 1000/],
    [
      "a day of another century",
      { ...FIXED, starting: "1026-12-01" },
      {},
      /check the year/,
    ],
    [
      "a month that has passed",
      { ...BY, month: "2026-11" },
      {},
      /passed already/,
    ],
    ["a month too far", { ...BY, month: "2227-01" }, {}, /check the year/],
    ["a repeat of 0", { ...BY, everyMonths: 0 }, {}, /1 to 600/],
    ["a refill to nothing", { ...REFILL, amount: 0 }, {}, /more than 0/],
    [
      "weeks of another century",
      { ...REFILL, weeksFrom: "1026-12-01" },
      {},
      /check the year/,
    ],
    [
      "weeks too far ahead",
      { ...REFILL, weeksFrom: "2077-01-01" },
      {},
      /check the year/,
    ],
    [
      "taking out all there is before the weeks begin",
      { ...REFILL, weeksFrom: "2027-01-01", keepExcess: false },
      {},
      /can't be after this month/,
    ],
    ["a refill of income", REFILL, { income: true }, /To Budget/],
    [
      "a refill of income in a tracking budget",
      REFILL,
      { income: true, tracking: true },
      /nothing left over/,
    ],
    ["no schedule", COVER, {}, /No schedule/],
    [
      "a schedule with no name",
      COVER,
      { schedule: schedule({ name: null }) },
      /no name/,
    ],
    [
      "one that is over",
      COVER,
      { schedule: schedule({ completed: true }) },
      /is over/,
    ],
    [
      "one with no amount",
      COVER,
      { schedule: schedule({ amount: null }) },
      /no amount/,
    ],
    [
      "money in, for spending",
      COVER,
      { schedule: schedule({ amount: { kind: "exact", from: 5, to: 5 } }) },
      /brings money in/,
    ],
    [
      "money out, for income",
      COVER,
      { income: true, tracking: true, schedule: schedule() },
      /pays money out/,
    ],
    [
      "saving up for a schedule in a tracking budget",
      COVER,
      { tracking: true, schedule: schedule() },
      /all in the month it is due/,
    ],
  ])("refuses %s", (_, terms, ground, why) => {
    const { reason } = refusalOf(() =>
      newStored(terms, [], { ...GROUND, ...ground }),
    );
    expect(reason).toMatch(why);
    expect(reason?.length).toBeLessThanOrEqual(300);
  });
});

describe("a category's list", () => {
  const added = newStored(FIXED, [], GROUND);
  const list = [ODD, ...newStored(BY, [], GROUND)];
  const ids = idsOf(list);
  const [odd = "", by = ""] = ids;
  const [id = ""] = idsOf(added);

  it("has one added last, once", () => {
    expect(checkAddition(list, ids, added)).toEqual([...list, ...added]);
    expect(checkAddition([...list, ...added], ids, added)).toBe("done");
  });

  it("refuses one added to another list, or there already", () => {
    for (const current of [[], [by, odd], [odd], [...ids, by]]) {
      expect(refusalOf(() => checkAddition(list, current, added)).code).toBe(
        "changed-since",
      );
    }
    const having = [...added, ...list];
    const { reason } = refusalOf(() =>
      checkAddition(having, [id, ...ids], added),
    );
    expect(reason).toMatch(/very automation already/);
  });

  it("has one removed, once", () => {
    expect(checkRemoval(list, ids, by)).toBe(1);
    expect(checkRemoval([ODD], ids, by)).toBe("done");
    // Of two alike, one stays.
    expect(checkRemoval([ODD, ODD], [odd, odd], odd)).toBe(0);
    expect(checkRemoval([ODD], [odd, odd], odd)).toBe("done");
  });

  describe("with a refill", () => {
    const pair = newStored(REFILL, [], GROUND);
    const [limit = {}, refill = {}] = pair;
    const [whole = ""] = idsOf(pair);

    it("has it added in one, once", () => {
      expect(checkAddition(list, ids, pair)).toEqual([...list, ...pair]);
      expect(checkAddition([...list, ...pair], ids, pair)).toBe("done");
      // Nobody else's half is taken for it.
      for (const half of pair) {
        expect(
          refusalOf(() => checkAddition([...list, half], ids, pair)).code,
        ).toBe("changed-since");
      }
    });

    it("has it removed in one, once", () => {
      const having = [limit, ...list, refill];
      expect(idsOf(having)).toEqual([...ids, whole]);
      expect(checkRemoval(having, [...ids, whole], whole)).toBe(2);
      expect(checkRemoval(list, [...ids, whole], whole)).toBe("done");
      for (const half of pair) {
        expect(
          refusalOf(() => checkRemoval([...list, half], [...ids, whole], whole))
            .code,
        ).toBe("changed-since");
      }
    });

    it("finds a repeat done where taking one out left a pair", () => {
      const second = { ...refill, priority: 2 };
      const having = [limit, refill, second];
      const three = idsOf(having);
      expect(three).toHaveLength(3);
      expect(checkRemoval(having, three, three[2] ?? "")).toBe(2);
      expect(idsOf(pair)).toHaveLength(1);
      expect(checkRemoval(pair, three, three[2] ?? "")).toBe("done");
    });

    it("refuses the same again, saying so", () => {
      expect(
        refusalOf(() => checkAddition(pair, [whole], pair)).reason,
      ).toMatch(/very automation already/);
    });

    const inside = { amount: 5, period: "monthly", hold: true };
    it.each<[string, StoredAutomation, RegExp]>([
      ["a limit", limit, /by its `balance-cap`/],
      ["a limit by the day", { ...limit, period: "daily" }, /`balance-cap`/],
      [
        "one inside a simple",
        { type: "simple", limit: inside },
        /`fixed-amount`/,
      ],
      [
        "one inside a fixed",
        { type: "periodic", limit: inside },
        /`fixed-amount`/,
      ],
      [
        "one inside what is left",
        { type: "remainder", limit: inside },
        /`whatever-is-left`/,
      ],
      ["a refill with no limit", refill, /a `refill-to-cap` already/],
    ])("refuses it where there is %s", (_, one, why) => {
      for (const run of [
        () => checkRoom([ODD, one], pair),
        () => checkAddition([ODD, one], idsOf([ODD, one]), pair),
      ]) {
        const { code, reason } = refusalOf(run);
        expect(code).toBe("invalid-request");
        expect(reason).toMatch(why);
        expect(reason?.length).toBeLessThanOrEqual(300);
      }
      // Any other kind may be added beside one.
      expect(checkAddition([one], idsOf([one]), added)).toHaveLength(2);
    });

    it("names another refill, with its cap, by its kind", () => {
      const other = newStored({ ...REFILL, amount: 5 }, [], GROUND);
      const { reason } = refusalOf(() => checkRoom(other, pair));
      expect(reason).toMatch(/by its `refill-up-to`.*delete_budget_automation/);
    });

    it("takes it beside others that have no limit", () => {
      checkRoom([ODD, { type: "simple", limit: null }, ...added], pair);
    });
  });

  it("refuses one removed from another list, or not in it", () => {
    expect(refusalOf(() => checkRemoval(list, [by], by)).code).toBe(
      "changed-since",
    );
    expect(refusalOf(() => checkRemoval(list, ids, "x")).reason).toMatch(
      /one of/,
    );
  });
});

describe("checkApplying", () => {
  const having = (
    categoryId: string,
    more: Partial<CategoryAutomations> = {},
  ): CategoryAutomations => ({
    categoryId,
    source: "notes",
    automations: [],
    noteLines: ["#template 5"],
    projected: 500,
    problem: null,
    ...more,
  });

  it("says what each asks for, in the order asked", () => {
    const found = [having("a"), having("b", { projected: 700 })];
    expect(checkApplying(["b", "a"], found)).toEqual([700, 500]);
  });

  it.each<[string, readonly string[], RegExp]>([
    ["none", [], /1 to 100/],
    ["too many", Array.from({ length: 101 }, String), /1 to 100/],
    ["one twice", ["a", "a"], /categories\[1\] is there twice/],
    ["one that isn't there", ["a", "x"], /categories\[1\] is no category/],
    [
      "one with none",
      ["a", "none"],
      /None of them.*categories\[1\] has no automations/,
    ],
  ])("refuses %s", (_, ids, why) => {
    const found = [having("a"), having("none", { noteLines: [] })];
    expect(refusalOf(() => checkApplying(ids, found)).reason).toMatch(why);
  });

  it("says why of each, of ten at most, in what a worker may answer", () => {
    const problems: AutomationProblem[] = [
      "income",
      "unreadable",
      "schedule-missing",
      "priorities-differ",
      "income-in-notes",
      "cannot-work-out",
    ];
    for (const problem of problems) {
      const ids = Array.from({ length: 100 }, (_, index) => `c${index}`);
      const found = ids.map((id) => having(id, { problem, projected: null }));
      const reason = refusalOf(() => checkApplying(ids, found)).reason ?? "";
      expect(reason.match(/categories\[/g)).toHaveLength(10);
      expect(reason).toContain("And 90 more");
      expect(reason.length).toBeLessThanOrEqual(MAX_APPLYING_REASON);
    }
  });
});

describe("checkAsPreviewed", () => {
  const giving = (count: number, amount: number): AutomationsRehearsed => ({
    before: month(),
    categories: Array.from({ length: count }, (_, index) => ({
      categoryId: `c${index}`,
      amount,
      projected: amount,
    })),
  });
  const asked = (count: number, amount: number) =>
    giving(count, amount).categories.map(({ categoryId }) => ({
      categoryId,
      current: 0,
      amount,
    }));

  it("takes the amounts the person saw, and no others", () => {
    checkAsPreviewed(asked(2, 500), giving(2, 500), USD);
    const { code, reason } = refusalOf(() =>
      checkAsPreviewed(
        [...asked(1, 700), ...asked(2, 500).slice(1)],
        giving(2, 700),
        USD,
      ),
    );
    expect(code).toBe("changed-since");
    expect(reason).toContain(
      "categories[1] would have $7.00 (700 cents), not $5.00 (500 cents)",
    );
    expect(reason).not.toContain("categories[0]");
  });

  it("says ten at most", () => {
    const { reason = "" } = refusalOf(() =>
      checkAsPreviewed(asked(100, 1), giving(100, 2), USD),
    );
    expect(reason.match(/categories\[/g)).toHaveLength(10);
    expect(reason).toContain("And 90 more");
  });
});
