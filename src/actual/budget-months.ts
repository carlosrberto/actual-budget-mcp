// The budget's months, as Actual's budget page computes them.
//
// Read in @actual-app/api 26.12.0 (loot-core's src/server/api.ts and
// src/server/budget/, in dist/index.js), and relied on here:
//
// - `getBudgetMonths()` lists the months that have a budget: from three
//   before the first transaction to a year or more ahead
//   (`getBudgetRange`). `getBudgetMonth(month)` throws for any other.
// - It answers the spreadsheet's own cells, so every number is the one
//   the app shows. They are computed in the copy, from its rows, when
//   it is loaded and as the download's sync applies changes; reading
//   them makes no sync message.
// - The budget is an envelope one unless the `budgetType` synced pref
//   is "tracking" (`isTrackingBudget`), and its cells differ:
//   - Envelope: `totalBudgeted` is negated, `toBudget` and the lines
//     above it exist. `forNextMonth` is only what was held by hand
//     (the `buffered` cell), where the app shows `buffered-selected`:
//     that, or else the income categories set to roll over. `toBudget`
//     is what's left after it, so it is worked back from the lines.
//   - Tracking: those lines don't exist (they read as null). Income
//     categories have a budget and a balance too. Hidden categories
//     and groups are in no total (`createCategoryGroup` in tracking.ts),
//     where an envelope budget's totals count them.
// - An income category in a spending group (envelope) has no budget or
//   balance cell, and its income counts in that group's activity, not
//   in the month's income.

import * as api from "@actual-app/api";
import { toCategory } from "./categories.js";
import { isMonth } from "./days.js";
import { ActualError } from "./errors.js";
import { integerOf, type Row, read, readPrefs } from "./query.js";
import type {
  BudgetMonth,
  BudgetMonthAmounts,
  BudgetMonthGroup,
} from "./types.js";

export async function readBudgetMonths(): Promise<readonly string[]> {
  return read(() => api.getBudgetMonths());
}

export async function readBudgetMonth(month: string): Promise<BudgetMonth> {
  if (!isMonth(month)) {
    throw new ActualError("invalid-request", {
      reason: "A month must be a real one, written YYYY-MM.",
    });
  }
  if (!(await readBudgetMonths()).includes(month)) {
    throw new ActualError("not-found", {
      reason: "The budget has no such month.",
    });
  }
  const tracking = (await readPrefs()).budgetType === "tracking";
  const answer = await read(() => api.getBudgetMonth(month));
  return toBudgetMonth(answer, tracking);
}

type Answer = Awaited<ReturnType<typeof api.getBudgetMonth>>;

const cents = (value: unknown) =>
  integerOf(value, "A budget amount was not an integer.");

/** A cell's integer, or null where the budget has no such cell. */
const cell = (value: unknown) =>
  value === null || value === undefined ? null : cents(value);

function amountsOf(row: Row): BudgetMonthAmounts {
  return {
    budgeted: cell(row.budgeted),
    activity: cents(row.spent ?? row.received ?? 0),
    balance: cell(row.balance),
  };
}

function toBudgetMonth(answer: Answer, tracking: boolean): BudgetMonth {
  const groups: BudgetMonthGroup[] = answer.categoryGroups.map((group) => ({
    ...toCategory(group as Row & { id: string; name: string }),
    ...amountsOf(group),
    categories: (group.categories ?? []).map((category) => ({
      ...toCategory(category as Row & { id: string; name: string }),
      ...amountsOf(category),
      rollsOverOverspending: category.carryover === true,
    })),
  }));
  const totals = {
    month: answer.month,
    income: cents(answer.totalIncome),
    spent: cents(answer.totalSpent),
    balance: cents(answer.totalBalance),
    groups,
  };
  if (tracking) {
    return {
      ...totals,
      type: "tracking",
      budgeted: cents(answer.totalBudgeted),
      budgetedIncome: groups.find((group) => group.income)?.budgeted ?? 0,
    };
  }
  const available = cents(answer.incomeAvailable);
  const overspent = cents(answer.lastMonthOverspent);
  // Negated by Actual; `0 -` rather than `-`, which would make -0.
  const budgeted = 0 - cents(answer.totalBudgeted);
  const toBudget = cents(answer.toBudget);
  return {
    ...totals,
    type: "envelope",
    budgeted,
    toBudget,
    fromLastMonth: cents(answer.fromLastMonth),
    lastMonthOverspent: overspent,
    heldForNextMonth: available + overspent - budgeted - toBudget,
  };
}
