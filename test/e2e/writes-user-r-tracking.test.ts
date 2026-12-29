// Budget automations of a tracking budget, in a currency without decimals,
// through MCP against the real Actual: there income has them too. User R's
// tracking budget is this file's alone.

import { afterAll, beforeAll, expect, it } from "vitest";
import { type BudgetedAnswer, from, monthOf } from "./budgeted.js";
import { context } from "./helpers.js";
import { type Writer, writer } from "./writes.js";

const MONTH = "2026-11";
const { userRTracking } = context();

let r: Writer;
beforeAll(async () => {
  r = await writer(userRTracking);
});
afterAll(async () => {
  await r?.server.close();
});

it("creates them for income, and a hidden category, in whole yen", async () => {
  for (const [category, amount] of [
    ["Salary", "200000"],
    ["Food", "30000"],
    ["Gifts", "500"],
  ]) {
    expect(
      await r.call("create_budget_automation", {
        category,
        automation: { kind: "fixed-amount", amount, starting: "2026-11-01" },
        currentAutomations: [],
      }),
    ).toMatchObject({
      created: true,
      now: { wouldBudget: { cents: Number(amount) * 100 }, problem: null },
    });
  }
  expect(
    await r.refused("create_budget_automation", {
      category: "Fun",
      automation: {
        kind: "fixed-amount",
        amount: "5.50",
        starting: "2026-11-01",
      },
      currentAutomations: [],
    }),
  ).toContain("no decimals");
});

const apply = (...categories: [string, string][]) => ({
  month: MONTH,
  categories: categories.map(([category, currentAmount]) => ({
    category,
    currentAmount,
  })),
});
const APPLY = "apply_budget_automations";

it("applies them together as Actual does, and a repeat never again", async () => {
  const before = await monthOf(r, MONTH);
  const args = apply(["Salary", "0"], ["Gifts", "0"]);
  // Actual comes to Gifts first, when nothing is planned to come in yet.
  const answer = await r.call<BudgetedAnswer>(APPLY, args);
  expect(answer).not.toHaveProperty("toBudget");
  expect(answer).toMatchObject({
    changed: true,
    categories: [
      { budgeted: from(0, 20000000) },
      { budgeted: from(0, 0), hidden: true },
    ],
  });
  const after = await monthOf(r, MONTH);
  expect(after.budgeted).toEqual({
    ...before.budgeted,
    Salary: 20000000,
  });
  // Applied again now, Actual would find the income there, and budget for
  // Gifts as well: the same call is refused instead, and changes nothing.
  const sent = await r.messages();
  const said = await r.refused(APPLY, args);
  expect(said).toMatch(
    /changed-since.*earlier, equal call may have been saved/,
  );
  expect(await r.messages()).toBe(sent);
  expect(await monthOf(r, MONTH)).toEqual(after);
});

it("has the income there for what is applied after it", async () => {
  const { ifApplied } = await r.call<{ ifApplied: unknown }>(
    "list_budget_automations",
    { month: MONTH, categories: ["Food", "Gifts"] },
  );
  expect(ifApplied).toMatchObject([
    { budgeted: { after: { cents: 3000000 } }, short: null },
    { budgeted: { after: { cents: 50000 } }, short: null },
  ]);
  const args = apply(["Food", "10000"], ["Gifts", "0"]);
  expect(await r.call<BudgetedAnswer>(APPLY, args)).toMatchObject({
    changed: true,
    categories: [
      { budgeted: from(1000000, 3000000) },
      { budgeted: from(0, 50000), hidden: true },
    ],
  });
  expect(await r.call<BudgetedAnswer>(APPLY, args)).toMatchObject({
    changed: false,
  });
});

it("covers a schedule all in the month it is due", async () => {
  const { categories } = await r.call<{ categories: unknown }>(
    "list_budget_automations",
    {
      month: MONTH,
      tryNew: {
        category: "Bills",
        automation: {
          kind: "cover-schedule",
          schedule: "Insurance",
          whenDue: true,
        },
      },
    },
  );
  expect(categories).toMatchObject([
    { problem: null, wouldBudget: { cents: 0 } },
  ]);
});
