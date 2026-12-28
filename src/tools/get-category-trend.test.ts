import { describe, expect, it } from "vitest";
import { monthsFrom } from "../actual/days.js";
import type { BudgetMonthCategory } from "../actual/index.js";
import { ACCOUNTS, USD } from "../testing/budget.js";
import { row } from "../testing/rows.js";
import { MAX_CHARS } from "./answer-size.js";
import { describeTrend, firstMonthOf } from "./get-category-trend.js";

const FOOD = {
  id: "food",
  name: "Food",
  group: "Daily",
  income: false,
  hidden: false,
};

const line = (month: string, activity: number) => ({
  month,
  category: {
    ...FOOD,
    budgeted: 0,
    activity,
    balance: 0,
    rollsOverOverspending: false,
  } satisfies BudgetMonthCategory & { group: string },
});

const LINES = [
  line("2026-08", 0),
  line("2026-09", -100),
  line("2026-10", 0),
  line("2026-11", -200),
  line("2026-12", -999),
];
const trend = (firstMonth: string | null, missing = 0) =>
  describeTrend([{ category: FOOD, lines: LINES, firstMonth }], USD, {
    today: "2026-12-15",
    missing,
  });

describe("the average", () => {
  it("starts at the first transaction and stops before this month; a quiet month counts", () => {
    const answer = trend("2026-09");
    expect(answer.monthlyAverage).toMatchObject({
      amount: { cents: -100 },
      months: 3,
      from: "2026-09",
      to: "2026-11",
    });
    expect(answer.total.cents).toBe(-1299);
    expect(answer.leftOut).toMatchObject([
      { what: "listed months not in the average", count: 1 },
    ]);
  });

  it("counts every month listed when the category is older than they are", () => {
    expect(trend("2020-01").monthlyAverage).toMatchObject({
      amount: { cents: -75 },
      months: 4,
    });
  });

  it.each([null, "2026-12"])("is null with a first month of %s", (first) => {
    expect(trend(first).monthlyAverage).toBeNull();
  });

  it("doesn't speak of a first transaction when there is none", () => {
    expect(trend(null).leftOut).toMatchObject([
      { count: 4, why: expect.stringContaining("has no transaction") },
    ]);
    expect(trend("2026-12").leftOut).toMatchObject([
      { count: 4, why: expect.stringContaining("first transaction") },
    ]);
  });

  it("says apart the months the budget doesn't have", () => {
    expect(trend("2026-08", 7).leftOut).toMatchObject([
      { what: "months before the budget starts", count: 7 },
    ]);
  });
});

describe("several categories", () => {
  const PETS = { ...FOOD, id: "pets", name: "Pets" };
  const pets = (budgeted: number | null) => ({
    category: PETS,
    lines: [
      line("2026-10", -50),
      line("2026-11", -30),
      line("2026-12", -1),
    ].map(({ month, category }) => ({
      month,
      category: { ...category, budgeted },
    })),
    firstMonth: "2026-11",
  });
  const food = {
    category: FOOD,
    lines: LINES.slice(2),
    firstMonth: "2026-10",
  };
  const asked = { today: "2026-12-15", missing: 0 };

  it("come one by one, and all together from the first of any", () => {
    const answer = describeTrend([food, pets(20)], USD, asked);
    expect(answer).not.toHaveProperty("category");
    expect(
      answer.categories?.map((one) => [
        one.name,
        one.total.cents,
        one.monthlyAverage?.amount.cents,
        one.monthlyAverage?.from,
      ]),
    ).toEqual([
      ["Food", -1199, -100, "2026-10"],
      ["Pets", -81, -30, "2026-11"],
    ]);
    expect(
      answer.months.map((m) => [m.month, m.activity.cents, m.budgeted?.cents]),
    ).toEqual([
      ["2026-10", -50, 20],
      ["2026-11", -230, 20],
      ["2026-12", -1000, 20],
    ]);
    expect(answer.total.cents).toBe(-1280);
    // (-50 - 230) / 2
    expect(answer.monthlyAverage).toMatchObject({
      amount: { cents: -140 },
      from: "2026-10",
      to: "2026-11",
    });
  });

  it("have no budgeted amount together when one has none", () => {
    const answer = describeTrend([food, pets(null)], USD, asked);
    expect(answer.months[0]).not.toHaveProperty("budgeted");
    expect(answer.months[0]).toHaveProperty("balance");
    expect(answer.categories?.[0]?.months[0]).toHaveProperty("budgeted");
  });

  it("are refused when the answer would be too long", () => {
    expect(() =>
      describeTrend(
        Array.from({ length: 50 }, () => ({
          ...food,
          lines: [...LINES, ...LINES],
        })),
        USD,
        asked,
      ),
    ).toThrow(expect.objectContaining({ code: "invalid-request" }));
  });
});

it("firstMonthOf is the category's earliest on-budget row", () => {
  const rows = [
    row({ categoryId: "food", date: "2026-10-02" }),
    row({ categoryId: "food", date: "2026-09-30" }),
    row({ categoryId: "food", date: "2026-01-01", accountId: "pension" }),
    row({ categoryId: "pets", date: "2026-01-01" }),
  ];
  expect(firstMonthOf("food", ACCOUNTS, rows)).toBe("2026-09");
  expect(firstMonthOf("clubs", ACCOUNTS, rows)).toBeNull();
});

it("fifteen categories fit in one answer over a year, whole", () => {
  const months = monthsFrom("2026-01", "2026-12");
  const one = {
    category: { ...FOOD, id: "00000000-0000-4000-8000-000000000000" },
    lines: months.map((month) => line(month, -123_456)),
    firstMonth: "2026-01",
  };
  const answer = describeTrend(Array(15).fill(one), USD, {
    today: "2026-12-15",
    missing: 0,
  });
  expect(answer.categories).toHaveLength(15);
  expect(JSON.stringify(answer).length).toBeLessThanOrEqual(MAX_CHARS);
});
