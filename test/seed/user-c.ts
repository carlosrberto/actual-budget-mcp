// User C's budget: an envelope budget with every case the tools that
// add things up can get wrong. Invented, like budgets.ts, and the right
// answers are worked out by hand here too, never computed by code.
//
// Cases from "The seed budget" (docs/plans/v1-server.md): 2 (a split
// with an uncategorized part), 3 (a refund, a reimbursement), 5 (a categorized transfer
// off budget) and one with no category, 8 (a deleted account), 10 (an
// income category in a spending group), 11 (a hidden category, and a
// hidden group whose category isn't hidden itself), 12 (uncategorized
// rows), 13 (budget months), 15 (future-dated rows: the tests ask as
// on 2026-12-15), 17 (first and last days of months). Also a transfer
// whose sides fall in different months, and a payee with accents.

import type { SeedBudget } from "./model.js";

/** The day the tests ask on. */
export const USER_C_TODAY = "2026-12-15";

export const USER_C: SeedBudget = {
  name: "User C Household",
  prefs: { defaultCurrencyCode: "USD" },
  groups: [
    {
      name: "Daily",
      categories: [
        { key: "groceries", name: "Groceries" },
        { key: "eatingOut", name: "Eating Out" },
        { key: "cashback", name: "Cashback", isIncome: true },
      ],
    },
    {
      name: "Home",
      categories: [
        { key: "rent", name: "Rent" },
        { key: "loan", name: "Loan Payments" },
        { key: "pets", name: "Pets", hidden: true },
      ],
    },
    {
      name: "Old Things",
      hidden: true,
      categories: [{ key: "clubs", name: "Clubs" }],
    },
    { name: "Nothing Yet", categories: [] },
    {
      name: "Income",
      income: true,
      categories: [{ key: "salary", name: "Salary" }],
    },
  ],
  accounts: [
    {
      key: "checking",
      name: "Checking",
      startingBalance: { amount: 500000, date: "2026-09-01" },
    },
    {
      key: "card",
      name: "Credit Card",
      startingBalance: { amount: -20000, date: "2026-09-01" },
    },
    {
      key: "pension",
      name: "Pension",
      offBudget: true,
      startingBalance: { amount: 1000000, date: "2026-09-01" },
    },
    {
      key: "homeLoan",
      name: "Home Loan",
      offBudget: true,
      startingBalance: { amount: -3000000, date: "2026-09-01" },
    },
    {
      key: "gone",
      name: "Gone Bank",
      startingBalance: { amount: 7777, date: "2026-09-01" },
      deleteAtEnd: true,
    },
  ],
  transactions: [
    // September.
    {
      account: "checking",
      date: "2026-09-01",
      amount: 300000,
      payee: "Payroll",
      category: "salary",
    },
    {
      account: "checking",
      date: "2026-09-05",
      amount: -8000,
      payee: "Corner Market",
      category: "groceries",
    },
    {
      account: "checking",
      date: "2026-09-15",
      amount: -100000,
      payee: "Landlord",
      category: "rent",
    },
    {
      account: "checking",
      date: "2026-09-30",
      amount: -1234,
      payee: "Corner Market",
      category: "groceries",
    },
    // October.
    {
      account: "checking",
      date: "2026-10-01",
      amount: 300000,
      payee: "Payroll",
      category: "salary",
    },
    {
      account: "checking",
      date: "2026-10-01",
      amount: -4321,
      payee: "Corner Market",
      category: "groceries",
    },
    {
      account: "checking",
      date: "2026-10-03",
      amount: -100000,
      payee: "Landlord",
      category: "rent",
    },
    // Goes with its account.
    {
      account: "gone",
      date: "2026-10-05",
      amount: -1111,
      payee: "Corner Market",
      category: "groceries",
    },
    {
      account: "card",
      date: "2026-10-08",
      amount: -6000,
      payee: "Corner Market",
      category: "groceries",
      cleared: false,
    },
    {
      account: "card",
      date: "2026-10-09",
      amount: 2500,
      payee: "Corner Market",
      category: "groceries",
      notes: "Refund",
    },
    {
      account: "checking",
      date: "2026-10-12",
      amount: -4500,
      payee: "Café Olé",
      category: "eatingOut",
      notes: "Lunch with the team",
    },
    {
      account: "checking",
      date: "2026-10-14",
      amount: -3000,
      payee: "Chess Club",
      category: "clubs",
    },
    {
      account: "checking",
      date: "2026-10-15",
      amount: -2000,
      payee: "Vet",
      category: "pets",
    },
    {
      account: "checking",
      date: "2026-10-20",
      amount: 1500,
      payee: "Card Rewards",
      category: "cashback",
    },
    {
      account: "checking",
      date: "2026-10-21",
      amount: -999,
      payee: "Unknown Shop",
    },
    {
      account: "checking",
      date: "2026-10-22",
      amount: -25000,
      transferTo: "pension",
    },
    {
      account: "checking",
      date: "2026-10-23",
      amount: -40000,
      transferTo: "homeLoan",
      category: "loan",
    },
    {
      account: "checking",
      date: "2026-10-25",
      amount: -7000,
      payee: "Big Box Store",
      notes: "Weekend shop",
      splits: [
        { amount: -5000, category: "groceries", notes: "Food" },
        { amount: -2000 },
      ],
    },
    {
      account: "checking",
      date: "2026-10-31",
      amount: -3500,
      transferTo: "card",
      arrivesOn: "2026-11-02",
    },
    {
      account: "checking",
      date: "2026-10-31",
      amount: -100,
      payee: "Café Olé",
      category: "eatingOut",
    },
    // November.
    {
      account: "checking",
      date: "2026-11-10",
      amount: -9000,
      payee: "Corner Market",
      category: "groceries",
    },
    {
      account: "checking",
      date: "2026-11-30",
      amount: -700,
      payee: "Corner Market",
      category: "groceries",
    },
    // Future-dated, as asked on USER_C_TODAY; and February's last day.
    {
      account: "checking",
      date: "2026-12-28",
      amount: -5555,
      payee: "Corner Market",
      category: "groceries",
    },
    {
      account: "checking",
      date: "2027-02-28",
      amount: -222,
      payee: "Corner Market",
      category: "groceries",
    },
    {
      account: "checking",
      date: "2027-03-01",
      amount: -333,
      payee: "Corner Market",
      category: "groceries",
    },
    // Income kept for March: its category rolls over from February.
    {
      account: "checking",
      date: "2027-02-01",
      amount: 300000,
      payee: "Payroll",
      category: "salary",
    },
    // Money in that nobody has categorized yet.
    {
      account: "checking",
      date: "2027-03-20",
      amount: 12345,
      payee: "Side Job",
    },
    // A lunch paid back: the category's month is above zero.
    {
      account: "checking",
      date: "2027-03-05",
      amount: 900,
      payee: "Colleague",
      category: "eatingOut",
    },
  ],
  budgeted: [
    { month: "2026-09", category: "groceries", amount: 10000 },
    { month: "2026-09", category: "rent", amount: 100000 },
    { month: "2026-10", category: "groceries", amount: 20000 },
    { month: "2026-10", category: "eatingOut", amount: 3000 },
    { month: "2026-10", category: "rent", amount: 100000 },
    { month: "2026-10", category: "loan", amount: 40000 },
    { month: "2026-11", category: "groceries", amount: 10000 },
  ],
  rollsOver: [{ month: "2026-10", category: "eatingOut" }],
  incomeRollsOver: [{ month: "2027-02", category: "salary" }],
  held: [{ month: "2026-10", amount: 50000 }],
};

/** The right answers, in cents. */
export const USER_C_EXPECTED = {
  budget: {
    "2026-09": {
      // 500000 - 20000 (the accounts' starting balances) + 300000
      income: 780000,
      // 10000 + 100000
      budgeted: 110000,
      // -8000 - 1234 - 100000
      spent: -109234,
      fromLastMonth: 0,
      lastMonthOverspent: 0,
      heldForNextMonth: 0,
      // 780000 - 110000
      toBudget: 670000,
      // 10000 - 9234
      balance: 766,
    },
    "2026-10": {
      income: 300000,
      // 20000 + 3000 + 100000 + 40000
      budgeted: 163000,
      // Groceries -12821, Eating Out -4600, Cashback +1500, Rent
      // -100000, Loan -40000, and the hidden Pets -2000, Clubs -3000.
      spent: -160921,
      fromLastMonth: 670000,
      lastMonthOverspent: 0,
      heldForNextMonth: 50000,
      // 670000 + 300000 - 163000 - 50000
      toBudget: 757000,
      // 7945 - 1600 - 2000 - 3000
      balance: 1345,
    },
    "2026-11": {
      income: 0,
      budgeted: 10000,
      // -9000 - 700
      spent: -9700,
      // 757000 + the 50000 held
      fromLastMonth: 807000,
      // Pets -2000 and Clubs -3000; Eating Out keeps its -1600.
      lastMonthOverspent: -5000,
      heldForNextMonth: 0,
      // 807000 - 5000 - 10000
      toBudget: 792000,
      // Groceries 7945 + 10000 - 9700 = 8245, Eating Out -1600
      balance: 6645,
    },
    "2027-02": {
      income: 300000,
      budgeted: 0,
      spent: -222,
      fromLastMonth: 792000,
      lastMonthOverspent: 0,
      // Not by hand: February's income, which rolls over.
      heldForNextMonth: 300000,
      // 792000 + 300000 - 300000
      toBudget: 792000,
      // Groceries 8245 - 5555 - 222 = 2468, Eating Out -1600
      balance: 868,
    },
  },
  /** October by category: budgeted, activity, balance. */
  october: {
    // -4321 - 6000 + 2500 - 5000; 766 + 20000 - 12821
    Groceries: [20000, -12821, 7945],
    // -4500 - 100
    "Eating Out": [3000, -4600, -1600],
    Rent: [100000, -100000, 0],
    "Loan Payments": [40000, -40000, 0],
    Pets: [0, -2000, -2000],
    Clubs: [0, -3000, -3000],
  },
  spendingOctober: {
    // -12821 - 4600 - 100000 - 40000 - 2000 - 3000 - 2999
    total: -165420,
    // Most first: amount, transactions.
    lines: [
      ["Rent", -100000, 1],
      ["Loan Payments", -40000, 1],
      ["Groceries", -12821, 4],
      ["Eating Out", -4600, 2],
      ["Clubs", -3000, 1],
      // Uncategorized: -999 and the split's -2000.
      [null, -2999, 2],
      ["Pets", -2000, 1],
    ],
    leftOut: {
      // 300000 + 1500 (Cashback)
      income: [2, 301500],
      // Its other side is November's.
      "transfers between the person's own accounts": [1, -3500],
      "uncategorized transfers with off-budget accounts": [1, -25000],
      // 25000 + 40000
      "transactions in off-budget accounts": [2, 65000],
    },
  },
  /** Groceries and Eating Out by month, all but the Credit Card's. */
  foodWithoutCard: {
    // -9234 - 13921 - 9700
    total: -32855,
    months: [
      ["2026-09", -9234],
      // -4321 - 5000 - 4600
      ["2026-10", -13921],
      ["2026-11", -9700],
    ],
    // -109234 - 165420 - 9700 is all the spending: 17 transactions, less 8.
    leftOut: [9, -251499],
  },
  /** Assets, debts and net worth at the end of each month. */
  netWorth: [
    // Checking 500000 + 300000 - 109234 = 690766, Pension 1000000;
    // Credit Card -20000, Home Loan -3000000.
    ["2026-09", 1690766, -3020000, -1329234, -1329234],
    // Checking 690766 + 300000 - 4321 - 100000 - 4500 - 3000 - 2000
    // + 1500 - 999 - 25000 - 40000 - 7000 - 100 = 805346 (the 3500 on
    // its way to the card counts when it arrives), Pension 1025000;
    // Credit Card -20000 - 6000 + 2500 = -23500, Home Loan -2960000.
    ["2026-10", 1830346, -2983500, -1153154, 176080],
    // Checking 805346 - 3500 - 9700 = 792146; Credit Card -20000.
    ["2026-11", 1817146, -2980000, -1162854, -9700],
    // The 28th counts, though it is still ahead.
    ["2026-12", 1811591, -2980000, -1168409, -5555],
  ],
  /** What `netWorth` adds up, account by account, for the same months. */
  balances: [
    ["Checking", [690766, 805346, 792146, 786591]],
    // -20000, then -6000 + 2500, then the 3500 that arrives.
    ["Credit Card", [-20000, -23500, -20000, -20000]],
    ["Pension", [1000000, 1025000, 1025000, 1025000]],
    ["Home Loan", [-3000000, -2960000, -2960000, -2960000]],
  ],
  /** Groceries and Eating Out side by side; the first is `groceriesTrend`. */
  foodTrend: {
    eatingOut: {
      months: [
        ["2026-09", 0],
        ["2026-10", -4600],
        ["2026-11", 0],
        ["2026-12", 0],
      ],
      // -4600 / 2: its first transaction is October's.
      monthlyAverage: -2300,
    },
    together: {
      months: [
        ["2026-09", -9234],
        // -12821 - 4600
        ["2026-10", -17421],
        ["2026-11", -9700],
        ["2026-12", -5555],
      ],
      total: -41910,
      // (-9234 - 17421 - 9700) / 3
      monthlyAverage: -12118,
    },
  },
  groceriesTrend: {
    months: [
      ["2026-09", -9234],
      ["2026-10", -12821],
      ["2026-11", -9700],
      ["2026-12", -5555],
    ],
    total: -37310,
    // (-9234 - 12821 - 9700) / 3; December isn't over.
    monthlyAverage: -10585,
  },
} as const;
