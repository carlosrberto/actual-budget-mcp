// User R's budgets, for budget automations. Each file of tests has its own,
// and makes the automations in it with Actual's own code, or with the tools:
// - e2e/automations-contract.test.ts has every kind, a category for each;
// - e2e/writes-user-r.test.ts creates, deletes and applies them;
// - e2e/writes-user-r-refill.test.ts fills categories up to an amount;
// - e2e/writes-user-r-tracking.test.ts does it in a tracking budget.
// Answers worked by hand.

import type { SeedBudget } from "./model.js";

const INCOME = {
  name: "Income",
  income: true,
  categories: [{ key: "salary", name: "Salary" }],
} as const;

/** Paid once, years ahead, so that no day of a run changes what it asks. */
const INSURANCE = {
  name: "Insurance",
  account: "checking",
  payee: "Insurer",
  amount: -510000,
  amountOp: "is",
  date: "2031-01-15",
} as const;

/** Paid once, in the month the tests budget. */
const BOILER = {
  ...INSURANCE,
  name: "Boiler",
  payee: "Plumber",
  amount: -60000,
  date: "2026-11-20",
} as const;

const CHECKING = {
  key: "checking",
  name: "Checking",
  startingBalance: { amount: 500000, date: "2026-10-01" },
} as const;

export const USER_R_KINDS: SeedBudget = {
  name: "User R Kinds",
  prefs: { defaultCurrencyCode: "USD" },
  groups: [
    {
      name: "Kinds",
      categories: [
        { key: "simple", name: "Simple" },
        { key: "periodic", name: "Periodic" },
        { key: "weekly", name: "Weekly" },
        { key: "by", name: "By" },
        { key: "spend", name: "Spend" },
        { key: "schedule", name: "Schedule" },
        { key: "percentage", name: "Percentage" },
        { key: "average", name: "Average" },
        { key: "weeklyAverage", name: "Weekly average" },
        { key: "copy", name: "Copy" },
        { key: "refill", name: "Refill" },
        { key: "remainder", name: "Remainder" },
        { key: "goal", name: "Goal" },
        { key: "unknown", name: "Unknown" },
        { key: "notes", name: "Notes" },
      ],
    },
    INCOME,
  ],
  accounts: [CHECKING],
  transactions: [
    {
      account: "checking",
      date: "2026-10-10",
      amount: -6000,
      payee: "Corner Market",
      category: "average",
    },
    {
      account: "checking",
      date: "2026-11-05",
      amount: 200000,
      payee: "Payroll",
      category: "salary",
    },
  ],
  schedules: [INSURANCE, BOILER],
  budgeted: [
    { month: "2026-10", category: "copy", amount: 7000 },
    { month: "2026-11", category: "goal", amount: 2500 },
  ],
};

const DAILY = {
  name: "Daily",
  categories: [
    { key: "food", name: "Food" },
    { key: "fun", name: "Fun" },
    { key: "trip", name: "Holiday" },
    { key: "bills", name: "Bills" },
    { key: "gifts", name: "Gifts", hidden: true },
    { key: "pets", name: "Pets" },
    { key: "clothes", name: "Clothes" },
    { key: "noted", name: "Noted" },
    { key: "mixed", name: "Mixed" },
  ],
} as const;

export const USER_R: SeedBudget = {
  name: "User R Envelopes",
  prefs: { defaultCurrencyCode: "USD" },
  groups: [DAILY, INCOME],
  accounts: [
    { ...CHECKING, startingBalance: { amount: 50000, date: "2026-10-01" } },
  ],
  transactions: [],
  schedules: [
    INSURANCE,
    { ...INSURANCE, name: "Old rent", completed: true },
    { ...INSURANCE, name: "Bonus", amount: 90000 },
  ],
  budgeted: [
    { month: "2026-11", category: "food", amount: 10000 },
    { month: "2026-11", category: "pets", amount: 1500 },
  ],
};

/** What each has left over from October, in January, is in its name's line. */
export const USER_R_REFILL: SeedBudget = {
  name: "User R Refill",
  prefs: { defaultCurrencyCode: "USD" },
  groups: [
    {
      name: "Daily",
      categories: [
        { key: "food", name: "Food" }, // 379.45
        { key: "fun", name: "Fun" }, // 150.00
        { key: "trip", name: "Holiday" }, // 150.00
        { key: "pets", name: "Pets" }, // 100.00
        { key: "fuel", name: "Fuel" }, // none, as those below
        { key: "clothes", name: "Clothes" },
        { key: "mixed", name: "Mixed" },
        { key: "gifts", name: "Gifts" },
      ],
    },
    INCOME,
  ],
  accounts: [CHECKING],
  transactions: [],
  budgeted: [
    { month: "2026-10", category: "food", amount: 37945 },
    { month: "2026-10", category: "fun", amount: 15000 },
    { month: "2026-10", category: "trip", amount: 15000 },
    { month: "2026-10", category: "pets", amount: 10000 },
  ],
};

export const USER_R_TRACKING: SeedBudget = {
  name: "User R Tracking",
  prefs: { defaultCurrencyCode: "JPY", budgetType: "tracking" },
  groups: [
    DAILY,
    {
      ...INCOME,
      categories: [...INCOME.categories, { key: "side", name: "Side job" }],
    },
  ],
  accounts: [
    {
      ...CHECKING,
      startingBalance: { amount: 10000000, date: "2026-10-01" },
    },
  ],
  transactions: [],
  schedules: [INSURANCE, { ...BOILER, amount: -6000000 }],
  budgeted: [{ month: "2026-11", category: "food", amount: 1000000 }],
};
