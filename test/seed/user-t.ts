// User T's budgets, whose rules are changed. Each file of tests has its own:
// - e2e/writes-user-t.test.ts: one rule of each kind, those that are read-only
//   here included, and a schedule, which has a rule of its own;
// - e2e/rules-contract.test.ts, which asks Actual itself.
// Answers worked by hand.

import type { SeedBudget } from "./model.js";

const CHECKING = {
  key: "checking",
  name: "Checking",
  startingBalance: { amount: 500000, date: "2026-09-01" },
} as const;

const SAVINGS = {
  key: "savings",
  name: "Savings",
  startingBalance: { amount: 100000, date: "2026-09-01" },
} as const;

const GROUPS = [
  {
    name: "Daily",
    categories: [
      { key: "delivery", name: "🛵 Delivery" },
      { key: "food", name: "Food" },
      { key: "fun", name: "Fun" },
      { key: "rent", name: "Rent" },
    ],
  },
  {
    name: "Income",
    income: true,
    categories: [{ key: "salary", name: "Salary" }],
  },
] as const;

const paid = (date: string, payee: string, category?: string) => ({
  account: "checking",
  date,
  amount: -1000,
  payee,
  ...(category === undefined ? {} : { category }),
});

const RENT = {
  name: "Rent",
  account: "checking",
  payee: "Landlord",
  amount: -90000,
  amountOp: "is",
  date: "2036-01-05",
} as const;

export const USER_T: SeedBudget = {
  name: "User T Rules",
  prefs: { defaultCurrencyCode: "USD" },
  groups: GROUPS,
  accounts: [CHECKING, SAVINGS],
  transactions: [
    paid("2026-11-05", "Kiosk", "fun"),
    paid("2026-11-06", "Bakery", "food"),
    paid("2026-11-07", "Cinema"),
    paid("2026-11-08", "Corner Market"),
  ],
  schedules: [RENT],
  payeeRules: [{ payee: "Bakery", category: "food" }],
  rules: [
    {
      payee: "Gym",
      actions: [
        {
          op: "set",
          field: "notes",
          options: { template: "At {{account_name}}" },
        },
      ],
    },
    // As the app's editor makes one that is no split.
    {
      payee: "Cinema",
      pre: true,
      actions: [
        {
          op: "set",
          field: "category",
          value: { category: "fun" },
          options: { splitIndex: 0 },
        },
        { op: "append-notes", value: " #out", options: { splitIndex: 0 } },
      ],
    },
  ],
  splitRules: [{ payee: "Corner Market", categories: ["food", "fun"] }],
};

export const USER_T_CONTRACT: SeedBudget = {
  name: "User T Contract",
  prefs: { defaultCurrencyCode: "USD" },
  groups: GROUPS,
  accounts: [CHECKING, SAVINGS],
  transactions: [paid("2026-11-05", "Kiosk"), paid("2026-11-06", "Bakery")],
  schedules: [RENT],
};
