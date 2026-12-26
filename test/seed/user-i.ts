// User I's budget, reconciled by e2e/writes-user-i.test.ts alone: an
// account with each kind of row that reconciling must lock or leave, and
// others to reconcile, to refuse, or that must stay as they are.

import type { SeedAccount, SeedBudget } from "./model.js";

const start = (amount: number) => ({ amount, date: "2026-10-01" });

/** Each reconciled once, with a request or its answer lost. */
const LOST: readonly SeedAccount[] = [
  { key: "jar", name: "Jar", startingBalance: start(3000) },
  { key: "tin", name: "Tin", startingBalance: start(4000) },
];

/**
 * What Checking has, by hand: 100000 to start, then -2500, 5000 (years
 * ahead), -3000 (a split), -900 (reconciled) and -7000 (a transfer) cleared;
 * -1800 not. To lock: all of the cleared but the -900.
 */
export const USER_I_CHECKING = {
  cleared: 91600,
  uncleared: -1800,
  toLockCount: 5,
} as const;

export const USER_I: SeedBudget = {
  name: "User I Reconciles",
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
    { key: "checking", name: "Checking", startingBalance: start(100000) },
    { key: "savings", name: "Savings", startingBalance: start(50000) },
    { key: "card", name: "Card", startingBalance: start(-20000) },
    {
      key: "house",
      name: "House",
      offBudget: true,
      startingBalance: start(900000),
    },
    { key: "ledger", name: "Ledger", startingBalance: start(1000) },
    { key: "odd", name: "Odd", startingBalance: start(1000) },
    { key: "shared", name: "Shared", startingBalance: start(2000) },
    ...LOST,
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
      category: "food",
    },
    {
      account: "checking",
      date: "2026-11-03",
      amount: -2500,
      payee: "Corner Market",
      category: "food",
    },
    {
      account: "checking",
      date: "2028-01-15",
      amount: 5000,
      payee: "Landlord",
    },
    {
      account: "checking",
      date: "2026-11-04",
      amount: -1800,
      payee: "Cinema",
      category: "fun",
      cleared: false,
    },
    {
      account: "checking",
      date: "2026-11-05",
      amount: -7000,
      transferTo: "savings",
    },
    {
      account: "checking",
      date: "2026-11-07",
      amount: -3000,
      payee: "Department Store",
      splits: [
        { amount: -1000, category: "food" },
        { amount: -2000, category: "fun" },
      ],
    },
    {
      account: "checking",
      date: "2026-11-09",
      amount: -900,
      payee: "Cinema",
      category: "fun",
      reconciled: true,
    },
    {
      account: "card",
      date: "2026-11-10",
      amount: -5000,
      payee: "Cinema",
      category: "fun",
    },
    {
      account: "shared",
      date: "2026-11-12",
      amount: -500,
      payee: "Cinema",
      category: "fun",
    },
    {
      account: "odd",
      date: "2026-11-11",
      amount: -400,
      payee: "Corner Market",
      splits: [
        { amount: -100, category: "food" },
        { amount: -300, category: "fun" },
      ],
    },
  ],
};
