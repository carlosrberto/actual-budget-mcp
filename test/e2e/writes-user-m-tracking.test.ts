// Setting and moving budgeted amounts of a tracking budget, in a currency
// without decimals, through MCP against the real Actual. User M's tracking
// budget is this file's alone.

import { afterAll, beforeAll, expect, it } from "vitest";
import { type BudgetedAnswer, from, monthOf } from "./budgeted.js";
import { context } from "./helpers.js";
import { notesOf } from "./in-actual.js";
import { type Writer, writer } from "./writes.js";

const MONTH = "2026-11";
const { userMTracking } = context();

let m: Writer;
beforeAll(async () => {
  m = await writer(userMTracking);
});
afterAll(async () => {
  await m?.server.close();
});

const call = (tool: string, args: Record<string, unknown>) =>
  m.call<BudgetedAnswer>(tool, args);

it("sets income too, and a hidden category, which no total counts", async () => {
  const before = await monthOf(m, MONTH);
  const answer = await call("update_budget_month_amounts", {
    month: MONTH,
    categories: [
      { category: "Salary", currentAmount: "200000", amount: "210000" },
      { category: "Food", currentAmount: "40000", amount: "45000" },
      { category: "Gifts", currentAmount: "1000", amount: "3000" },
    ],
  });
  expect(answer).not.toHaveProperty("toBudget");
  expect(answer).toMatchObject({
    changed: true,
    categories: [
      { budgeted: from(20000000, 21000000) },
      { budgeted: from(4000000, 4500000), balance: from(4000000, 4500000) },
      { budgeted: from(100000, 300000), hidden: true },
    ],
    totals: {
      budgetType: "tracking",
      budgetedIncome: { cents: 21000000 },
      budgeted: { cents: 4500000, formatted: "¥45,000" },
    },
  });
  const after = await monthOf(m, MONTH);
  expect(after.totals).toEqual(answer.totals);
  expect(after.budgeted).toEqual({
    ...before.budgeted,
    Salary: 21000000,
    Food: 4500000,
    Gifts: 300000,
  });
});

it("doesn't call income negative when more came in than planned", async () => {
  const { categories } = await call("update_budget_month_amounts", {
    month: "2026-10",
    categories: [{ category: "Salary", currentAmount: "0", amount: "1000" }],
  });
  // Actual's balance: what was planned less the 3000 received.
  expect(categories).toMatchObject([{ balance: from(-300000, -200000) }]);
  expect(categories[0]).not.toHaveProperty("negative");
});

it("moves an amount once, with the line in the month's notes in whole yen", async () => {
  const args = {
    month: MONTH,
    from: "Food",
    to: "Fun",
    amount: "5000",
    fromBudgeted: "45000",
    toBudgeted: "0",
  };
  expect(await call("move_budgeted_amount", args)).toMatchObject({
    changed: true,
    categories: [
      { budgeted: from(4500000, 4000000) },
      { budgeted: from(0, 500000) },
    ],
  });
  const stored = await m.messages();
  expect(await call("move_budgeted_amount", args)).toMatchObject({
    changed: false,
  });
  expect(await m.messages()).toBe(stored);
  expect((await monthOf(m, MONTH)).budgeted).toMatchObject({
    Food: 4000000,
    Fun: 500000,
  });
  expect(await notesOf(userMTracking, MONTH)).toEqual([
    expect.stringMatching(
      /^- Reassigned 5,000 from Food → Fun on [A-Z][a-z]+ \d\d$/,
    ),
  ]);
});

it("refuses to move income, and decimals of a yen, and saves nothing", async () => {
  const stored = await m.messages();
  const move = {
    month: MONTH,
    from: "Salary",
    to: "Food",
    amount: "5",
    fromBudgeted: "210000",
    toBudgeted: "40000",
  };
  expect(await m.refused("move_budgeted_amount", move)).toMatch(
    /`from` is income/,
  );
  expect(
    await m.refused("move_budgeted_amount", {
      ...move,
      from: "Fun",
      fromBudgeted: "5000",
      amount: "0.50",
    }),
  ).toContain("no decimals");
  expect(await m.messages()).toBe(stored);
});
