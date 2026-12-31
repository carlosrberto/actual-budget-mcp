// User U's budgets, whose payees are merged. Each file of tests has its own:
// - e2e/writes-user-u.test.ts: a shop written in three ways, with a split, rules
//   and a schedule among them;
// - e2e/payees-contract.test.ts, which asks Actual itself.
// Answers worked by hand.

import type { SeedBudget } from "./model.js";

const ACCOUNTS = [
  {
    key: "checking",
    name: "Checking",
    startingBalance: { amount: 500000, date: "2026-09-01" },
  },
  {
    key: "savings",
    name: "Savings",
    startingBalance: { amount: 100000, date: "2026-09-01" },
  },
] as const;

const GROUPS = [
  {
    name: "Daily",
    categories: [
      { key: "food", name: "Food" },
      { key: "fun", name: "Fun" },
    ],
  },
  {
    name: "Income",
    income: true,
    categories: [{ key: "salary", name: "Salary" }],
  },
] as const;

const paid = (date: string, payee: string, amount = -1000) => ({
  account: "checking",
  date,
  amount,
  payee,
});

const RENT = {
  name: "Rent",
  account: "checking",
  payee: "LANDLORD 01",
  amount: -90000,
  amountOp: "is",
  date: "2036-01-05",
} as const;

/** Of the bakery: 1, 2 and, as the parts of a split, 2 more. */
export const USER_U: SeedBudget = {
  name: "User U Payees",
  prefs: { defaultCurrencyCode: "USD" },
  groups: GROUPS,
  accounts: ACCOUNTS,
  transactions: [
    paid("2026-11-05", "Bakery"),
    paid("2026-11-06", "BAKERY 01"),
    paid("2026-11-07", "BAKERY 01"),
    {
      ...paid("2026-11-08", "BAKERY 02", -3000),
      splits: [
        { amount: -1000, category: "food" },
        { amount: -2000, category: "fun" },
      ],
    },
    paid("2026-11-09", "Kiosk"),
    paid("2026-11-10", "Landlord", -90000),
    paid("2026-11-11", "LANDLORD 01", -90000),
  ],
  schedules: [RENT],
  payeeRules: [
    { payee: "Bakery", category: "food" },
    { payee: "BAKERY 01", category: "fun" },
    { payee: "BAKERY 02", category: "food" },
    { payee: "Kiosk", category: "fun" },
  ],
};

export const USER_U_CONTRACT: SeedBudget = {
  name: "User U Contract",
  prefs: { defaultCurrencyCode: "USD" },
  groups: GROUPS,
  accounts: ACCOUNTS,
  transactions: [
    paid("2026-11-05", "One"),
    paid("2026-11-06", "Two"),
    paid("2026-11-07", "Three"),
    paid("2026-11-08", "Kept"),
    {
      ...paid("2026-11-09", "Split", -3000),
      splits: [
        { amount: -1000, category: "food" },
        { amount: -2000, category: "fun" },
      ],
    },
  ],
  schedules: [{ ...RENT, payee: "Two" }],
  payeeRules: [{ payee: "One", category: "food" }],
};
