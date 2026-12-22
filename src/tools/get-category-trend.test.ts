import { describe, expect, it } from "vitest";
import type { BudgetMonthCategory } from "../actual/index.js";
import { ACCOUNTS, USD } from "../testing/budget.js";
import { row } from "../testing/rows.js";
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
  describeTrend(FOOD, LINES, USD, {
    today: "2026-12-15",
    firstMonth,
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
