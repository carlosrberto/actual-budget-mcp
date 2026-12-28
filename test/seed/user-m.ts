// User M's budgets, whose budgeted amounts are changed by
// e2e/writes-user-m*.test.ts alone: an envelope one with money held,
// overspending kept and not, and a hidden category; and a tracking one,
// where income has an amount too. Answers worked by hand.

import type { SeedBudget } from "./model.js";

const DAILY = {
  name: "Daily",
  categories: [
    { key: "food", name: "Food" },
    { key: "fun", name: "Fun" },
    { key: "trip", name: "Holiday" },
    { key: "clothes", name: "Clothes" },
    { key: "gifts", name: "Gifts", hidden: true },
  ],
} as const;
const INCOME = {
  name: "Income",
  income: true,
  categories: [{ key: "salary", name: "Salary" }],
} as const;

export const USER_M: SeedBudget = {
  name: "User M Envelopes",
  prefs: { defaultCurrencyCode: "USD" },
  groups: [DAILY, INCOME],
  accounts: [
    {
      key: "checking",
      name: "Checking",
      startingBalance: { amount: 500000, date: "2026-10-01" },
    },
  ],
  transactions: [
    {
      account: "checking",
      date: "2026-11-05",
      amount: -45000,
      payee: "Corner Market",
      category: "food",
    },
    {
      account: "checking",
      date: "2026-11-06",
      amount: -32000,
      payee: "Travel Agency",
      category: "trip",
    },
  ],
  budgeted: [
    { month: "2026-11", category: "food", amount: 40000 },
    { month: "2026-11", category: "fun", amount: 10000 },
    { month: "2026-11", category: "trip", amount: 30000 },
    { month: "2026-11", category: "gifts", amount: 2000 },
  ],
  rollsOver: [{ month: "2026-11", category: "trip" }],
  held: [{ month: "2026-11", amount: 5000 }],
};

/**
 * To Budget: November, 500000 less 82000 budgeted and 5000 held; December,
 * those 413000 and the 5000, less the 5000 that Food overspent. Holiday
 * keeps its own 2000.
 */
export const USER_M_TO_BUDGET = { november: 413000, december: 413000 } as const;

export const USER_M_TRACKING: SeedBudget = {
  name: "User M Tracking",
  prefs: { defaultCurrencyCode: "JPY", budgetType: "tracking" },
  groups: [DAILY, INCOME],
  accounts: [
    {
      key: "wallet",
      name: "Wallet",
      startingBalance: { amount: 10000000, date: "2026-10-01" },
    },
  ],
  transactions: [
    // With nothing budgeted for income that month.
    {
      account: "wallet",
      date: "2026-10-25",
      amount: 300000,
      payee: "Payroll",
      category: "salary",
    },
  ],
  budgeted: [
    { month: "2026-11", category: "food", amount: 4000000 },
    { month: "2026-11", category: "gifts", amount: 100000 },
    { month: "2026-11", category: "salary", amount: 20000000 },
  ],
};
