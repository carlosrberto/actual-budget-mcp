// User Q's budgets, for what is done with schedules (decision 0040). The
// first is changed by e2e/writes-user-q.test.ts alone; its schedules are
// years ahead but for one, so the day of the run changes nothing. The
// second is e2e/writes-user-q-posting.test.ts's, which makes its schedules
// around the day of the run and lets Actual post them. The third is
// e2e/writes-user-q-ids.test.ts's, which adds schedules whose ids Actual
// wouldn't make.

import type { SeedBudget } from "./model.js";

/** What the one schedule due today would post, on Checking. */
export const USER_Q_DUE = -1987;

const start = (amount: number) => ({ amount, date: "2026-10-01" });

const SHARED = {
  prefs: { defaultCurrencyCode: "USD" },
  groups: [
    {
      name: "Daily",
      categories: [
        { key: "home", name: "Home" },
        { key: "fun", name: "Fun" },
      ],
    },
  ],
} as const;

const monthly = (day: string) =>
  ({ frequency: "monthly", start: day, endMode: "never" }) as const;

export const USER_Q: SeedBudget = {
  ...SHARED,
  name: "User Q Schedules",
  accounts: [
    { key: "checking", name: "Checking", startingBalance: start(500000) },
    { key: "savings", name: "Savings", startingBalance: start(50000) },
    {
      key: "old",
      name: "Old Account",
      startingBalance: start(1000),
      closeAtEnd: true,
    },
  ],
  transactions: [
    {
      account: "old",
      date: "2026-10-02",
      amount: -1000,
      payee: "Corner Market",
    },
    {
      account: "checking",
      date: "2026-11-05",
      amount: -88000,
      payee: "Landlord",
      category: "home",
    },
    {
      account: "checking",
      date: "2026-11-06",
      amount: -7000,
      transferTo: "savings",
    },
    {
      account: "checking",
      date: "2026-11-07",
      amount: -3000,
      payee: "Department Store",
      splits: [
        { amount: -1000, category: "home" },
        { amount: -2000, category: "fun" },
      ],
    },
  ],
  dueSchedules: [
    { name: "Gym", account: "checking", payee: "Gym", amount: USER_Q_DUE },
  ],
  schedules: [
    {
      name: "Insurance",
      account: "checking",
      payee: "Insurer",
      amount: -5000,
      amountOp: "is",
      date: monthly("2031-01-15"),
      posts: true,
    },
    {
      name: "Rent",
      account: "checking",
      payee: "Landlord",
      amount: -90000,
      amountOp: "is",
      date: monthly("2031-01-05"),
    },
    {
      name: "Power",
      account: "checking",
      payee: "Power Company",
      amount: -6000,
      amountOp: "isapprox",
      date: monthly("2031-01-20"),
    },
    {
      name: "Water",
      account: "checking",
      payee: "Water Works",
      amount: { num1: -4000, num2: -2000 },
      amountOp: "isbetween",
      date: monthly("2031-01-21"),
    },
    {
      name: "To savings",
      account: "checking",
      transferTo: "savings",
      amount: -7000,
      amountOp: "is",
      date: monthly("2031-01-06"),
    },
    {
      name: "Car tax",
      account: "checking",
      payee: "Tax Office",
      amount: -12000,
      amountOp: "is",
      date: "2031-02-10",
    },
    {
      name: "Finished",
      account: "checking",
      payee: "Old Club",
      amount: -1500,
      amountOp: "is",
      date: monthly("2031-01-01"),
      completed: true,
    },
  ],
};

export const USER_Q_POSTING: SeedBudget = {
  ...SHARED,
  name: "User Q Posting",
  accounts: [
    { key: "checking", name: "Checking", startingBalance: start(500000) },
    { key: "savings", name: "Savings", startingBalance: start(50000) },
  ],
  transactions: [],
};

export const USER_Q_IDS: SeedBudget = {
  ...SHARED,
  name: "User Q Ids",
  accounts: [
    { key: "checking", name: "Checking", startingBalance: start(500000) },
  ],
  transactions: [
    {
      account: "checking",
      date: "2026-11-05",
      amount: -88000,
      payee: "Landlord",
      category: "home",
    },
  ],
  schedules: [
    {
      name: "Rent",
      account: "checking",
      payee: "Landlord",
      amount: -90000,
      amountOp: "is",
      date: monthly("2031-01-05"),
    },
    {
      name: "Power",
      account: "checking",
      payee: "Power Company",
      amount: -6000,
      amountOp: "is",
      date: monthly("2031-01-20"),
    },
  ],
};
