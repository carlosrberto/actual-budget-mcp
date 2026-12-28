import { describe, expect, it } from "vitest";
import { ACCOUNTS, GROUPS, PAYEES, USD } from "../testing/budget.js";
import { row } from "../testing/rows.js";
import { MAX_CHARS } from "./answer-size.js";
import { describeSpending } from "./get-spending-summary.js";

const RANGE = { start: "2026-10-01", end: "2026-10-31" };
const BUDGET = {
  accounts: ACCOUNTS,
  groups: GROUPS,
  payees: PAYEES,
  format: USD,
  rows: [
    row({ categoryId: "food", amount: -500, payeeId: "p1" }),
    row({ categoryId: "food", amount: 100, payeeId: "p1" }),
    row({ categoryId: "clubs", amount: -300, payeeId: "p2" }),
    row({ amount: -50 }),
    // A salary nobody has categorized yet.
    row({ amount: 300_000 }),
    row({ categoryId: "salary", amount: 1_000 }),
  ],
};

it("never lets an uncategorized deposit hide spending", () => {
  const answer = describeSpending(BUDGET, RANGE, {
    groupBy: "category",
    limit: 100,
  });
  // -500 + 100 - 300 - 50
  expect(answer.total.cents).toBe(-750);
  expect(
    answer.lines.map((l) => [l.name, l.amount.cents, l.count, l.hidden]),
  ).toEqual([
    ["Food", -400, 2, undefined],
    ["Clubs", -300, 1, true],
    [null, -50, 1, undefined],
  ]);
  expect(answer.leftOut.map((l) => [l.what, l.count, l.amount?.cents])).toEqual(
    [
      ["income", 1, 1_000],
      ["money in with no category", 1, 300_000],
    ],
  );
});

it("keeps in the total what it cuts from the lines", () => {
  const answer = describeSpending(BUDGET, RANGE, {
    groupBy: "payee",
    limit: 1,
  });
  expect(answer.total.cents).toBe(-750);
  expect(answer.lines).toHaveLength(1);
  expect(answer.leftOut[0]).toMatchObject({
    what: "lines past the limit",
    count: 2,
    amount: { cents: -350 },
  });
});

describe("with filters", () => {
  const byWhat = (answer: ReturnType<typeof describeSpending>) =>
    Object.fromEntries(
      answer.leftOut.map((l) => [l.what, [l.count, l.amount?.cents]]),
    );

  it("says what was applied, and what spending that leaves out", () => {
    const answer = describeSpending(BUDGET, RANGE, {
      groupBy: "category",
      limit: 100,
      category: ["Food", "Salary"],
    });
    expect(answer.filters).toEqual({
      category: [
        { id: "food", name: "Food" },
        { id: "salary", name: "Salary" },
      ],
    });
    expect(answer.total.cents).toBe(-400);
    // -400 - 350 is the whole; the deposit is not of these categories.
    expect(byWhat(answer)).toEqual({
      "spending the filters leave out": [2, -350],
      income: [1, 1_000],
    });
  });

  it("keeps what has no category when one is excluded", () => {
    const answer = describeSpending(BUDGET, RANGE, {
      groupBy: "category",
      limit: 100,
      exclude: { category: "Food" },
    });
    expect(answer.total.cents).toBe(-350);
    expect(byWhat(answer)).toEqual({
      "spending the filters leave out": [2, -400],
      income: [1, 1_000],
      "money in with no category": [1, 300_000],
    });
  });
});

describe("by month", () => {
  const range = { start: "2026-08-15", end: "2026-10-31" };
  const rows = [
    row({ categoryId: "food", amount: -500, date: "2026-08-20" }),
    row({ categoryId: "food", amount: -70, date: "2026-10-01" }),
    row({ categoryId: "food", amount: -30, date: "2026-10-31" }),
    row({ categoryId: "clubs", amount: -300, date: "2026-10-31" }),
  ];
  const asked = { groupBy: "category", limit: 100, byMonth: true } as const;
  const perMonth = (
    months: ReturnType<typeof describeSpending>["months"] = [],
  ) => months.map((m) => [m.month, m.amount.cents]);

  it("gives every month's total, and each line's months that have any", () => {
    const answer = describeSpending({ ...BUDGET, rows }, range, asked);
    expect(perMonth(answer.months)).toEqual([
      ["2026-08", -500],
      ["2026-09", 0],
      ["2026-10", -400],
    ]);
    expect(answer.lines.map((l) => [l.name, perMonth(l.months)])).toEqual([
      [
        "Food",
        [
          ["2026-08", -500],
          ["2026-10", -100],
        ],
      ],
      ["Clubs", [["2026-10", -300]]],
    ]);
  });

  it("is absent unless asked", () => {
    const answer = describeSpending({ ...BUDGET, rows }, range, {
      ...asked,
      byMonth: false,
    });
    expect(answer).not.toHaveProperty("months");
    expect(answer).not.toHaveProperty("filters");
    expect(answer.lines[0]).not.toHaveProperty("months");
  });

  it("cuts the lines that would make it too long, and says so", () => {
    const payees = Array.from({ length: 200 }, (_, n) => ({
      id: `payee-${n}`,
      name: `Shop ${n}`,
      transferAccountId: null,
    }));
    const months = ["01", "02", "03", "04", "05", "06", "07", "08", "09"];
    const answer = describeSpending(
      {
        ...BUDGET,
        payees,
        rows: payees.flatMap(({ id }) =>
          months.map((m) => row({ payeeId: id, date: `2026-${m}-10` })),
        ),
      },
      { start: "2026-01-01", end: "2026-09-30" },
      { ...asked, groupBy: "payee", limit: 200 },
    );
    expect(JSON.stringify(answer).length).toBeLessThanOrEqual(MAX_CHARS);
    expect(answer.lines.length).toBeGreaterThan(30);
    expect(answer.total.cents).toBe(-180_000);
    expect(answer.leftOut).toMatchObject([
      {
        what: "lines past the limit",
        count: 200 - answer.lines.length,
        amount: { cents: -900 * (200 - answer.lines.length) },
        why: expect.stringContaining("fewer months"),
      },
    ]);
  });
});
