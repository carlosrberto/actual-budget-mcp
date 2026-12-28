// Setting and moving budgeted amounts over a fake copy: what is written,
// what makes it unconfirmed, and what the log is told (decision 0038).

import { describe, expect, it } from "vitest";
import { USD } from "../../testing/budget.js";
import { MONTH, month } from "../../testing/months.js";
import { ActualError } from "../errors.js";
import { MALFORMED } from "../plain-data.js";
import type { BudgetedChange, BudgetedMove, BudgetMonth } from "../types.js";
import type { ChangeCopy, ChangeWriter } from "./kind.js";
import { moveBudgeted } from "./move-budgeted.js";
import { setBudgeted } from "./set-budgeted.js";

/** A copy whose month is each of these in turn, and what was written in it. */
function copyOf(...months: (BudgetMonth | Error)[]) {
  const written: unknown[] = [];
  const write = {
    setBudgeted: async (...args: unknown[]) => {
      written.push(args);
    },
    moveBudgeted: async (...args: unknown[]) => {
      written.push(args);
    },
  } as unknown as ChangeWriter;
  const copy = {
    budgetMonth: async () => {
      const next = months.shift();
      if (next === undefined || next instanceof Error) {
        throw next ?? new Error("read once too often");
      }
      return next;
    },
    format: async () => USD,
    commit: async (make: (write: ChangeWriter) => Promise<unknown>) => {
      await make(write);
    },
    readBack: (use: () => Promise<unknown>) =>
      use().catch(() => {
        throw new ActualError("write-unconfirmed");
      }),
  } as unknown as ChangeCopy;
  return { copy, written };
}

const SET: BudgetedChange = {
  month: MONTH,
  categories: [
    { categoryId: "food", current: 100, amount: 300 },
    { categoryId: "pets", current: 0, amount: 50 },
  ],
};
const MOVE: BudgetedMove = {
  month: MONTH,
  fromId: "food",
  toId: "pets",
  amount: 70,
  fromBudgeted: 100,
  toBudgeted: 0,
};

describe("setting amounts", () => {
  it("writes those that differ, answers the month before and after, and logs those", async () => {
    const before = month({ food: 100, pets: 50 });
    const now = month({ food: 300, pets: 50 });
    const { copy, written } = copyOf(before, now);
    const result = await setBudgeted.make(SET, copy);
    expect(result).toEqual({ changed: true, before, now });
    expect(written).toEqual([[MONTH, [{ categoryId: "food", amount: 300 }]]]);
    expect(setBudgeted.touched(result, SET)).toEqual({ ids: ["food"] });
  });

  it("writes nothing for a repeat, nor for a list with one refused", async () => {
    const done = month({ food: 300, pets: 50 });
    const repeat = copyOf(done);
    const result = await setBudgeted.make(SET, repeat.copy);
    expect(result).toEqual({ changed: false, before: done, now: done });
    expect(setBudgeted.touched(result, SET)).toBeNull();
    expect(repeat.written).toEqual([]);
    const stale = copyOf(month({ food: 100, pets: 7 }));
    await expect(setBudgeted.make(SET, stale.copy)).rejects.toMatchObject({
      code: "changed-since",
    });
    expect(stale.written).toEqual([]);
  });

  it.each([
    ["the one written", month({ food: 301, pets: 50 })],
    ["one that had its amount already", month({ food: 300, pets: 51 })],
    ["a month that can't be read", new Error("broken")],
  ])("is unconfirmed with another amount on %s", async (_, after) => {
    const { copy } = copyOf(month({ food: 100, pets: 50 }), after);
    await expect(setBudgeted.make(SET, copy)).rejects.toMatchObject({
      code: "write-unconfirmed",
    });
    expect(setBudgeted.idsAsked(SET)).toEqual(["food", "pets"]);
  });
});

describe("moving an amount", () => {
  it("sends one move with the currency's code, and logs both sides", async () => {
    const before = month({ food: 100 });
    const now = month({ food: 30, pets: 70 });
    const { copy, written } = copyOf(before, now);
    const result = await moveBudgeted.make(MOVE, copy);
    expect(result).toEqual({ changed: true, before, now });
    expect(written).toEqual([[MOVE, "USD"]]);
    expect(moveBudgeted.touched(result, MOVE)).toEqual({
      ids: ["food", "pets"],
    });
  });

  it("sends nothing for a repeat", async () => {
    const { copy, written } = copyOf(month({ food: 30, pets: 70 }));
    const result = await moveBudgeted.make(MOVE, copy);
    expect(result.changed).toBe(false);
    expect(written).toEqual([]);
    expect(moveBudgeted.touched(result, MOVE)).toBeNull();
  });

  it.each([
    ["the first side", month({ food: 31, pets: 70 })],
    ["the second side", month({ food: 30, pets: 71 })],
  ])("is unconfirmed with another amount on %s", async (_, after) => {
    const { copy } = copyOf(month({ food: 100 }), after);
    await expect(moveBudgeted.make(MOVE, copy)).rejects.toMatchObject({
      code: "write-unconfirmed",
    });
    expect(moveBudgeted.idsAsked(MOVE)).toEqual(["food", "pets"]);
  });
});

describe("what another process sent", () => {
  it("is taken by its known fields, and dropped with any missing", () => {
    expect(setBudgeted.parse({ ...SET, note: "x" })).toEqual(SET);
    expect(moveBudgeted.parse({ ...MOVE, note: "x" })).toEqual(MOVE);
    for (const field of Object.keys(MOVE)) {
      expect(moveBudgeted.parse({ ...MOVE, [field]: undefined })).toBe(
        MALFORMED,
      );
    }
    for (const field of Object.keys(SET.categories[0] ?? {})) {
      const categories = [{ ...SET.categories[0], [field]: undefined }];
      expect(setBudgeted.parse({ ...SET, categories })).toBe(MALFORMED);
    }
    for (const bad of [null, {}, { month: MONTH }, { ...SET, month: 1 }]) {
      expect(setBudgeted.parse(bad)).toBe(MALFORMED);
    }
  });
});
