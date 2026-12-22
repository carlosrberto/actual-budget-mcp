// User D's budget: a tracking budget (Actual's other kind), and every
// kind of schedule. The schedules are years ahead, so whatever day the
// tests run none is due, and Actual stores the first date of each as its
// next; the tests ask as on USER_D_TODAY. Cases 13 (tracking) and 16 of
// "The seed budget" (docs/plans/v1-server.md). Answers worked by hand.

import type { SeedBudget } from "./model.js";

/** A Monday. */
export const USER_D_TODAY = "2031-03-10";

export const USER_D: SeedBudget = {
  name: "User D Personal",
  prefs: { defaultCurrencyCode: "GBP", budgetType: "tracking" },
  groups: [
    {
      name: "Everyday",
      categories: [
        { key: "food", name: "Food" },
        { key: "housing", name: "Housing" },
        { key: "surprise", name: "Surprise", hidden: true },
      ],
    },
    {
      name: "Income",
      income: true,
      categories: [{ key: "salary", name: "Salary" }],
    },
  ],
  accounts: [
    {
      key: "main",
      name: "Main",
      startingBalance: { amount: 100000, date: "2026-09-01" },
    },
    {
      key: "savings",
      name: "Savings",
      startingBalance: { amount: 50000, date: "2026-09-01" },
    },
  ],
  transactions: [
    {
      account: "main",
      date: "2026-10-01",
      amount: 200000,
      payee: "Payroll",
      category: "salary",
    },
    {
      account: "main",
      date: "2026-10-06",
      amount: -30000,
      payee: "Market Hall",
      category: "food",
    },
    {
      account: "main",
      date: "2026-10-07",
      amount: -5000,
      payee: "Gift Shop",
      category: "surprise",
    },
    {
      account: "main",
      date: "2031-03-01",
      amount: -90000,
      payee: "Landlord",
      category: "housing",
      schedule: "Rent",
    },
  ],
  budgeted: [
    { month: "2026-10", category: "food", amount: 40000 },
    { month: "2026-10", category: "surprise", amount: 1000 },
    { month: "2026-10", category: "salary", amount: 210000 },
  ],
  schedules: [
    // Its first payment is made (above).
    {
      name: "Rent",
      account: "main",
      payee: "Landlord",
      amount: -90000,
      amountOp: "is",
      date: { frequency: "monthly", start: "2031-03-01", endMode: "never" },
    },
    // Fridays; the first went by unpaid.
    {
      name: "Cleaner",
      account: "main",
      payee: "Cleaner",
      amount: -4000,
      amountOp: "isapprox",
      date: { frequency: "weekly", start: "2031-03-07", endMode: "never" },
    },
    {
      name: "Phone",
      account: "main",
      payee: "Phone Company",
      amount: -700,
      amountOp: "is",
      date: "2031-03-10",
    },
    {
      name: "Insurance",
      account: "main",
      payee: "Insurer",
      amount: { num1: -20000, num2: -30000 },
      amountOp: "isbetween",
      date: "2031-03-15",
    },
    {
      name: "To savings",
      account: "main",
      transferTo: "savings",
      amount: -5000,
      amountOp: "is",
      date: "2031-03-20",
    },
    // The 22nd is a Saturday.
    {
      name: "Parking",
      account: "main",
      payee: "Car Park",
      amount: -1000,
      amountOp: "is",
      date: {
        frequency: "monthly",
        start: "2031-03-22",
        skipWeekend: true,
        weekendSolveMode: "after",
        endMode: "never",
      },
    },
    // The last Friday of each month.
    {
      name: "Pay",
      account: "main",
      payee: "Payroll",
      amount: 200000,
      amountOp: "is",
      date: {
        frequency: "monthly",
        start: "2031-03-01",
        patterns: [{ type: "FR", value: -1 }],
        endMode: "never",
      },
    },
    {
      name: "Old club",
      account: "main",
      payee: "Chess Club",
      amount: -1500,
      amountOp: "is",
      date: "2031-01-10",
      completed: true,
    },
  ],
};

/** The right answers, in cents. */
export const USER_D_EXPECTED = {
  october: {
    income: 200000,
    budgetedIncome: 210000,
    // Surprise is hidden, so a tracking budget's totals leave out its
    // 1000 budgeted and -5000 spent.
    budgeted: 40000,
    spent: -30000,
    // 40000 - 30000
    balance: 10000,
    // 200000 - 30000
    saved: 170000,
    // 210000 - 40000
    budgetedSavings: 170000,
  },
  /** In order: name, status, next date, expected, ahead, missed. */
  schedules: [
    [
      "Cleaner",
      "missed",
      "2031-03-07",
      -4000,
      ["2031-03-14", "2031-03-21", "2031-03-28", "2031-04-04"],
      ["2031-03-07"],
    ],
    ["Phone", "due", "2031-03-10", -700, ["2031-03-10"], []],
    ["Insurance", "upcoming", "2031-03-15", -25000, ["2031-03-15"], []],
    ["To savings", "scheduled", "2031-03-20", -5000, ["2031-03-20"], []],
    ["Parking", "scheduled", "2031-03-24", -1000, ["2031-03-24"], []],
    ["Pay", "scheduled", "2031-03-28", 200000, ["2031-03-28"], []],
    // 30 days from the 10th end on 2031-04-08.
    ["Rent", "scheduled", "2031-04-01", -90000, ["2031-04-01"], []],
  ],
  // 4 * -4000 - 700 - 25000 - 1000 - 90000
  toPay: -132700,
  toReceive: 200000,
} as const;
