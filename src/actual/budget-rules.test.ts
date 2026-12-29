// What setting and moving budgeted amounts are refused for, and what a
// repeat is told, over plain data (decision 0038).

import { describe, expect, it } from "vitest";
import { USD } from "../testing/budget.js";
import { MONTH, month } from "../testing/months.js";
import {
  amountsMoved,
  categoryIn,
  checkAmounts,
  checkMove,
  checkTogether,
  MAX_BUDGETED,
  MAX_BUDGETED_REASON,
} from "./budget-rules.js";
import { ActualError } from "./errors.js";
import type { BudgetedMove, BudgetMonth } from "./types.js";

type Asked = [categoryId: string, current: number, amount: number];

const set = (there: BudgetMonth, ...asked: Asked[]) =>
  checkAmounts(
    {
      month: MONTH,
      categories: asked.map(([categoryId, current, amount]) => ({
        categoryId,
        current,
        amount,
      })),
    },
    there,
    USD,
  );

function refusal(run: () => unknown): ActualError {
  try {
    run();
  } catch (thrown) {
    expect(thrown).toBeInstanceOf(ActualError);
    return thrown as ActualError;
  }
  throw new Error("It wasn't refused");
}

describe("setting amounts", () => {
  const THERE = month({ food: 30000, pets: 500 });

  it.each<[string, Asked, object[]]>([
    [
      "as the call says",
      ["food", 30000, 40000],
      [{ categoryId: "food", amount: 40000 }],
    ],
    ["the amount asked for", ["food", 25000, 30000], []],
    ["both", ["food", 30000, 30000], []],
  ])("with %s there, writes only what differs", (_, asked, written) => {
    expect(set(THERE, asked)).toEqual(written);
  });

  it("finishes a list that is half done, and takes hidden ones, 0 and less", () => {
    expect(
      set(THERE, ["food", 100, 30000], ["pets", 500, 0], ["clubs", 0, -2000]),
    ).toEqual([
      { categoryId: "pets", amount: 0 },
      { categoryId: "clubs", amount: -2000 },
    ]);
  });

  it("refuses them all for one with another amount, and says both", () => {
    const refused = refusal(() =>
      set(THERE, ["pets", 500, 600], ["food", 25000, 40000]),
    );
    expect(refused.code).toBe("changed-since");
    expect(refused.reason).toBe(
      "None of them was changed. categories[1] has $300.00 (30000 cents) budgeted now, not $250.00 (25000 cents). Read the month again, and ask the person.",
    );
  });

  it("refuses income in an envelope budget, and sets it in a tracking one", () => {
    const refused = refusal(() => set(THERE, ["salary", 0, 100]));
    expect(refused).toMatchObject({
      code: "invalid-request",
      reason: expect.stringMatching(/^None.*categories\[0\] is income/),
    });
    const tracking = month({}, { type: "tracking" });
    expect(set(tracking, ["salary", 0, 100])).toHaveLength(1);
  });

  it("refuses an unknown one, a list with two reasons, and one twice", () => {
    expect(refusal(() => set(THERE, ["gone", 0, 1])).code).toBe("not-found");
    const both = refusal(() => set(THERE, ["gone", 0, 1], ["food", 0, 1]));
    expect(both.code).toBe("invalid-request");
    expect(both.reason).toMatch(/categories\[0\].*categories\[1\]/);
    const twice = refusal(() =>
      set(THERE, ["food", 30000, 1], ["food", 30000, 2]),
    );
    expect(twice.reason).toContain("categories[1] is there twice");
  });

  it("refuses no category, too many, and what is no amount", () => {
    expect(refusal(() => set(THERE)).code).toBe("invalid-request");
    const many = Array.from(
      { length: MAX_BUDGETED + 1 },
      (_, index): Asked => [`c${index}`, 0, 1],
    );
    expect(refusal(() => set(THERE, ...many)).reason).toContain("1 to 100");
    for (const amount of [1.5, Number.NaN, 1e15]) {
      expect(refusal(() => set(THERE, ["food", 30000, amount])).code).toBe(
        "invalid-request",
      );
    }
  });

  it("names ten at most, so that the reason is never too long to be told", () => {
    const large = -999_999_999_999;
    const [group] = THERE.groups;
    const [food] = group?.categories ?? [];
    if (group === undefined || food === undefined) throw new Error("no food");
    const ids = Array.from({ length: MAX_BUDGETED }, (_, i) => `c${i}`);
    const full: BudgetMonth = {
      ...THERE,
      groups: [
        {
          ...group,
          categories: ids.map((id) => ({ ...food, id, budgeted: large })),
        },
      ],
    };
    const refused = refusal(() =>
      set(full, ...ids.map((id): Asked => [id, large + 1, 0])),
    );
    expect(refused.reason).toContain("categories[9] has");
    expect(refused.reason).not.toContain("categories[10]");
    expect(refused.reason).toContain("And 90 more can't be set.");
    expect(refused.reason?.length).toBeLessThanOrEqual(MAX_BUDGETED_REASON);
  });
});

describe("moving an amount", () => {
  const MOVE: BudgetedMove = {
    month: MONTH,
    fromId: "food",
    toId: "clubs",
    amount: 10000,
    fromBudgeted: 30000,
    toBudgeted: 500,
  };
  const move = (there: BudgetMonth, change: Partial<BudgetedMove> = {}) =>
    checkMove({ ...MOVE, ...change }, there, USD);

  it.each([
    ["as the call says", 30000, 500, "move"],
    ["as the move leaves them", 20000, 10500, "done"],
  ])("with both %s, it is to %s", (_, food, clubs, answer) => {
    expect(move(month({ food, clubs }))).toBe(answer);
  });

  it.each([
    ["one side moved", 20000, 500],
    ["the other side moved", 30000, 10500],
    ["the source changed", 29999, 500],
    ["the target changed", 30000, 501],
    ["moved twice", 10000, 20500],
  ])("is refused with %s, and says what both have", (_, food, clubs) => {
    const refused = refusal(() => move(month({ food, clubs })));
    expect(refused.code).toBe("changed-since");
    expect(refused.reason).toContain(`(${food} cents) budgeted now`);
    expect(refused.reason).toContain(`(${clubs} cents) budgeted now`);
    expect(refused.reason).toContain("the call says $300.00 (30000 cents)");
  });

  it("takes more than there is, and from one with nothing budgeted", () => {
    const there = month({ clubs: 500 }, { carried: { food: 9000 } });
    expect(move(there, { fromBudgeted: 0 })).toBe("move");
    expect(amountsMoved({ ...MOVE, fromBudgeted: 0 })).toEqual([
      { categoryId: "food", amount: -10000 },
      { categoryId: "clubs", amount: 10500 },
    ]);
  });

  it("refuses to leave an amount that no later call could say", () => {
    // The most that a call can write: 9999999999.99.
    const most = 999_999_999_999;
    const full = { fromBudgeted: 1, toBudgeted: most - 1, amount: 1 };
    expect(move(month({ food: 1, clubs: most - 1 }), full)).toBe("move");
    for (const [food, clubs] of [
      [1, most],
      [-most, 1],
    ] as const) {
      const over = { fromBudgeted: food, toBudgeted: clubs, amount: 1 };
      expect(refusal(() => move(month({ food, clubs }), over)).reason).toMatch(
        /ten billion/,
      );
    }
  });

  it.each(["envelope", "tracking"] as const)(
    "is between spending categories only, in an %s budget",
    (type) => {
      const there = month({ food: 30000, clubs: 500 }, { type });
      expect(move(there)).toBe("move");
      for (const side of [
        { fromId: "salary", fromBudgeted: 0 },
        { toId: "salary", toBudgeted: 0 },
      ]) {
        expect(refusal(() => move(there, side))).toMatchObject({
          code: "invalid-request",
          reason: expect.stringContaining("spending categories only"),
        });
      }
    },
  );

  it.each<[string, Partial<BudgetedMove>, string]>([
    ["the same category", { toId: "food" }, "invalid-request"],
    ["nothing", { amount: 0 }, "invalid-request"],
    ["less than nothing", { amount: -5 }, "invalid-request"],
    ["part of a cent", { amount: 0.5 }, "invalid-request"],
    ["an unknown category", { fromId: "gone" }, "not-found"],
  ])("refuses to move %s", (_, change, code) => {
    const there = month({ food: 30000, clubs: 500 });
    expect(refusal(() => move(there, change)).code).toBe(code);
  });
});

it("finds a category as hidden when its group is", () => {
  expect(categoryIn(month(), "clubs")?.hidden).toBe(true);
  expect(categoryIn(month(), "pets")?.hidden).toBe(true);
  expect(categoryIn(month(), "food")?.hidden).toBe(false);
  expect(categoryIn(month(), "gone")).toBeUndefined();
});

describe("amounts worked out from each other", () => {
  const together = (there: BudgetMonth, ...asked: Asked[]) =>
    checkTogether(
      asked.map(([categoryId, current, amount]) => ({
        categoryId,
        current,
        amount,
      })),
      there,
      USD,
    );
  const FOOD: Asked = ["food", 100, 300];
  const PETS: Asked = ["pets", 0, 500];

  it("are taken from the call's amounts, or when all are there", () => {
    together(month({ food: 100 }), FOOD, PETS);
    together(month({ food: 300, pets: 500 }), FOOD, PETS);
    // One that stays as it is belongs to both.
    together(month({ food: 300 }), FOOD, ["pets", 0, 0]);
  });

  it.each([
    ["some of each", month({ food: 300 }), "categories[0] has $3.00"],
    [
      "another amount",
      month({ food: 100, pets: 7 }),
      "categories[1] has $0.07",
    ],
  ])("are refused with %s", (_, there, why) => {
    const { code, reason } = refusal(() => together(there, FOOD, PETS));
    expect(code).toBe("changed-since");
    expect(reason).toContain(why);
    expect(reason?.match(/categories\[/g)).toHaveLength(1);
  });

  it("are refused in what an answer may say, however many", () => {
    const many = Array.from(
      { length: MAX_BUDGETED },
      (): Asked => ["food", 1, 2],
    );
    const { reason = "" } = refusal(() => together(month(), ...many));
    expect(reason).toContain("And 90 more");
    expect(reason.length).toBeLessThanOrEqual(MAX_BUDGETED_REASON);
  });
});
