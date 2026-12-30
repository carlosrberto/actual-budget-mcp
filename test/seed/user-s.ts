// User S's budgets, whose categories and groups are changed. Each file of tests
// has its own:
// - e2e/writes-user-s.test.ts, an envelope budget: a category with an emoji,
//   hidden ones, a hidden group, and Food with a bit of everything that a delete has to move;
// - e2e/writes-user-s-groups.test.ts, an envelope budget with few of them;
// - e2e/writes-user-s-tracking.test.ts, where income has budgeted amounts;
// - e2e/categories-contract.test.ts, which asks Actual itself, in one of each
//   kind.
// Answers worked by hand.

import type { SeedBudget } from "./model.js";

const INCOME = {
  name: "Income",
  income: true,
  categories: [
    { key: "salary", name: "Salary" },
    { key: "bonus", name: "Bonus" },
  ],
} as const;

const CHECKING = {
  key: "checking",
  name: "Checking",
  startingBalance: { amount: 500000, date: "2026-09-01" },
} as const;

const row = (date: string, amount: number, category: string) => ({
  account: "checking",
  date,
  amount,
  payee: "Corner Market",
  category,
});

export const USER_S: SeedBudget = {
  name: "User S Envelopes",
  prefs: { defaultCurrencyCode: "USD" },
  groups: [
    {
      name: "Daily",
      categories: [
        { key: "delivery", name: "🛵 Delivery" },
        { key: "food", name: "Food" },
        { key: "fun", name: "Fun" },
        { key: "gifts", name: "Gifts", hidden: true },
        { key: "rent", name: "Rent" },
      ],
    },
    {
      name: "Home",
      categories: [
        { key: "repairs", name: "Repairs" },
        { key: "garden", name: "Garden" },
      ],
    },
    {
      name: "Attic",
      hidden: true,
      categories: [{ key: "clubs", name: "Clubs" }],
    },
    INCOME,
  ],
  accounts: [CHECKING],
  // Food: three, a part of a split counted.
  transactions: [
    row("2026-09-10", -1000, "food"),
    row("2026-11-05", -2500, "food"),
    {
      account: "checking",
      date: "2026-11-06",
      amount: -3000,
      payee: "Corner Market",
      splits: [
        { amount: -1200, category: "food" },
        { amount: -1800, category: "fun" },
      ],
    },
    { ...row("2026-11-07", -900, "rent"), payee: "Landlord" },
  ],
  budgeted: [
    { month: "2026-09", category: "food", amount: 7000 },
    { month: "2026-10", category: "food", amount: 8000 },
    { month: "2026-11", category: "food", amount: 9000 },
    { month: "2026-10", category: "gifts", amount: 500 },
    { month: "2026-12", category: "gifts", amount: 600 },
  ],
  payeeRules: [
    { payee: "Bakery", category: "food" },
    { payee: "Plant Shop", category: "garden" },
  ],
};

/** The groups' tests' own: four spending groups, two of them empty. */
export const USER_S_GROUPS: SeedBudget = {
  name: "User S Groups",
  prefs: { defaultCurrencyCode: "USD" },
  groups: [
    { name: "🏠 Home", categories: [{ key: "rent", name: "Rent" }] },
    {
      name: "Shut",
      categories: [{ key: "stamps", name: "Stamps", hidden: true }],
    },
    { name: "Empty", categories: [] },
    { name: "Attic", hidden: true, categories: [] },
    INCOME,
  ],
  accounts: [CHECKING],
  transactions: [{ ...row("2026-11-07", -900, "rent"), payee: "Landlord" }],
};

export const USER_S_TRACKING: SeedBudget = {
  name: "User S Tracking",
  prefs: { defaultCurrencyCode: "USD", budgetType: "tracking" },
  groups: [
    {
      name: "Daily",
      categories: [
        { key: "food", name: "Food" },
        { key: "fun", name: "Fun" },
      ],
    },
    INCOME,
  ],
  accounts: [CHECKING],
  transactions: [
    { ...row("2026-11-05", 200000, "salary"), payee: "Payroll" },
    { ...row("2026-11-06", 30000, "bonus"), payee: "Payroll" },
  ],
  budgeted: [
    { month: "2026-10", category: "food", amount: 4000 },
    { month: "2026-11", category: "food", amount: 5000 },
    { month: "2026-11", category: "fun", amount: 1000 },
    { month: "2026-11", category: "salary", amount: 190000 },
  ],
};

export const USER_S_CONTRACT: SeedBudget = {
  name: "User S Contract",
  prefs: { defaultCurrencyCode: "USD" },
  groups: [
    {
      name: "Letters",
      categories: [
        { key: "a", name: "A" },
        { key: "b", name: "B" },
        { key: "c", name: "C" },
        { key: "d", name: "D" },
      ],
    },
    { name: "Other", categories: [{ key: "x", name: "X" }] },
    INCOME,
  ],
  accounts: [CHECKING],
  transactions: [
    row("2026-09-10", -1000, "a"),
    row("2026-11-05", -2500, "a"),
    row("2026-11-06", -700, "b"),
    { ...row("2026-11-02", 200000, "salary"), payee: "Payroll" },
  ],
  budgeted: [
    { month: "2026-09", category: "a", amount: 100 },
    { month: "2026-10", category: "a", amount: 200 },
    { month: "2026-11", category: "a", amount: 400 },
    { month: "2026-11", category: "b", amount: 50 },
    { month: "2026-12", category: "b", amount: 60 },
  ],
  rollsOver: [{ month: "2026-11", category: "a" }],
  payeeRules: [{ payee: "Bakery", category: "a" }],
};

/** Its own copy: the contract is about what Actual does to it. */
export const USER_S_CONTRACT_TRACKING: SeedBudget = {
  ...USER_S_TRACKING,
  name: "User S Contract Tracking",
};
