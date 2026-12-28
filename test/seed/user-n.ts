// User N's budget, changed by e2e/statements-user-n.test.ts alone: a
// November on Checking with each kind of line a statement meets (decision
// 0039), and a Wallet for the rest, so that Checking's numbers stay the
// ones worked out here.
//
// November's statement, line by line, and what each is:
//
// | line | day   | amount  | in Checking                        |
// | ---- | ----- | ------- | ---------------------------------- |
// | 0    | 11-03 | -12.50  | Corner Market, the same day        |
// | 1    | 11-05 | -42.00  | Book Shop, 5 days later            |
// | 2    | 11-12 | -90.00  | a split's whole (60 + 30)          |
// | 3    | 11-15 | -200.00 | a transfer to Savings              |
// | 4    | 11-18 | -15.00  | Gym, reconciled                    |
// | 5, 6 | 11-20 | -2.90   | two equal bus fares: doubtful      |
// | 7    | 11-22 | -33.00  | missing                            |
// | 8    | 11-23 | -8.40   | missing                            |
// | 9    | 11-23 | 64.00   | missing                            |
//
// Florist, 11-25, has no line; the starting balance is on 11-01.

import type { SeedBudget } from "./model.js";

/** What each schedule due today would post, on Wallet. */
export const USER_N_DUE = {
  /** Paid by an item added from a statement. */
  rent: -4321,
  /** Paid by nobody: that it is posted shows that the schedules ran. */
  gym: -1987,
} as const;

/** Checking's balance once the statement's lines are in, each cleared. */
export const USER_N_CLEARED_AFTER = 65730;

const uncleared = { cleared: false } as const;

export const USER_N: SeedBudget = {
  name: "User N Statements",
  prefs: { defaultCurrencyCode: "USD" },
  groups: [
    {
      name: "Daily",
      categories: [
        { key: "food", name: "Food" },
        { key: "fun", name: "Fun" },
      ],
    },
  ],
  accounts: [
    {
      key: "checking",
      name: "Checking",
      startingBalance: { amount: 100000, date: "2026-11-01" },
    },
    {
      key: "savings",
      name: "Savings",
      startingBalance: { amount: 50000, date: "2026-10-01" },
    },
    {
      key: "wallet",
      name: "Wallet",
      startingBalance: { amount: 20000, date: "2026-10-01" },
    },
  ],
  transactions: [
    {
      account: "checking",
      date: "2026-11-03",
      amount: -1250,
      payee: "Corner Market",
      ...uncleared,
    },
    {
      account: "checking",
      date: "2026-11-10",
      amount: -4200,
      payee: "Book Shop",
      ...uncleared,
    },
    {
      account: "checking",
      date: "2026-11-12",
      amount: -9000,
      payee: "Hardware Store",
      splits: [
        { amount: -6000, category: "food" },
        { amount: -3000, category: "fun" },
      ],
      ...uncleared,
    },
    {
      account: "checking",
      date: "2026-11-15",
      amount: -20000,
      transferTo: "savings",
      ...uncleared,
    },
    {
      account: "checking",
      date: "2026-11-18",
      amount: -1500,
      payee: "Gym",
      reconciled: true,
    },
    {
      account: "checking",
      date: "2026-11-20",
      amount: -290,
      payee: "City Bus",
      ...uncleared,
    },
    {
      account: "checking",
      date: "2026-11-20",
      amount: -290,
      payee: "City Bus",
      ...uncleared,
    },
    {
      account: "checking",
      date: "2026-11-25",
      amount: -777,
      payee: "Florist",
      ...uncleared,
    },
  ],
  dueSchedules: [
    {
      name: "Rent",
      account: "wallet",
      payee: "Landlord",
      amount: USER_N_DUE.rent,
    },
    { name: "Gym", account: "wallet", payee: "Gym", amount: USER_N_DUE.gym },
  ],
  payeeRules: [{ payee: "Corner Market", category: "food" }],
};
