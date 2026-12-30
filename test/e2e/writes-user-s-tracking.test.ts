// Deleting categories of a tracking budget, where income has budgeted amounts
// that Actual would lose, through MCP against the real Actual. User S's
// tracking budget is this file's alone.

import { afterAll, beforeAll, expect, it } from "vitest";
import { monthOf } from "./budgeted.js";
import { now } from "./categories.js";
import { context } from "./helpers.js";
import { type Writer, writer } from "./writes.js";

const { userSTracking } = context();
const DELETE = "delete_category";

let s: Writer;
beforeAll(async () => {
  s = await writer(userSTracking);
});
afterAll(async () => {
  await s?.server.close();
});

it("moves what a spending one has budgeted", async () => {
  await s.call(DELETE, {
    category: "Food",
    current: now("Food", "Daily"),
    transferTo: "Fun",
  });
  expect((await monthOf(s, "2026-10")).budgeted).toMatchObject({ Fun: 4000 });
  expect((await monthOf(s, "2026-11")).budgeted).toMatchObject({ Fun: 6000 });
});

it("keeps income with budgeted amounts, and moves it once they are 0", async () => {
  const args = {
    category: "Salary",
    current: now("Salary", "Income"),
    transferTo: "Bonus",
  };
  const before = await s.messages();
  expect(await s.refused(DELETE, args)).toMatch(
    /budgeted in 1 month, which Actual would lose/,
  );
  expect(await s.messages()).toBe(before);
  await s.call("update_budget_month_amounts", {
    month: "2026-11",
    categories: [{ category: "Salary", currentAmount: "1900", amount: "0" }],
  });
  expect(await s.call(DELETE, args)).toMatchObject({
    deleted: true,
    moved: { transactions: 1, budgetedMonths: 0 },
  });
  expect(await s.rows({ category: "Bonus" })).toHaveLength(2);
});
