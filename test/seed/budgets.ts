// The seed budgets and their right answers. Invented people, places and
// amounts. The expected values are worked out by hand from the rows
// below (the sums are written out), not computed by code, so a test
// that compares against them checks Actual and the adapter, not itself.
//
// Cases from "The seed budget" (docs/plans/v1-server.md) covered so far:
//   1. amounts scaled by Actual's own amountToInteger: 8.115 becomes
//      812 (8.115 * 100 is exactly 811.5 as a double, rounded up), and
//      1.005 becomes 100, not 101 (1.005 * 100 is 100.49999999999999);
//      and 19.99 three times, summed in integer cents;
//   2. a split across two categories, one with no other rows that month;
//   4. a transfer between on-budget accounts, made with runTransfers;
//   5. a categorized transfer from on-budget to off-budget;
//   6. an off-budget account with its own activity;
//   7. a closed account with history in a past month;
//   9. a starting balance on each account;
//  14. an uncleared row and a reconciled row (Travel Card);
//  16. (part) a schedule due today that posts automatically, which
//      opening the budget must not post (decision 0004).
// Also the amounts' formatting: user A's budget is in euros, written
// "1.234,56 €" (symbol after, a narrow no-break space); user B's in yen,
// with no decimals (case 1's no-decimals currency).
// Also: user B's budget is end-to-end encrypted, has a row made after the
// upload (a sync message, not part of the file), and a split whose
// children don't add up to its parent.
// Also: user A's budget is renamed after its upload, so every download
// gets a `prefs` message whose write the library doesn't await (0010),
// and its file on the server says it was last uploaded long ago, which
// would make the library upload it, were the date kept (0004).
// The rest are added by the phases whose tools need them.

import { utils } from "@actual-app/api";
import type { SeedBudget } from "./model.js";

/** Amounts as Actual scales them: Math.round(amount * 100). */
const EIGHT_115 = utils.amountToInteger(8.115);
const ONE_005 = utils.amountToInteger(1.005);

export const USER_A: SeedBudget = {
  name: "User A Household",
  renamedAfterUpload: "User A and Family Household",
  uploadedLongAgo: true,
  groups: [
    {
      name: "Living",
      categories: [
        { key: "groceries", name: "Groceries" },
        { key: "dining", name: "Dining Out" },
        { key: "household", name: "Household" },
      ],
    },
    {
      name: "Saving",
      categories: [{ key: "investments", name: "Investments" }],
    },
    {
      name: "Income",
      income: true,
      categories: [{ key: "salary", name: "Salary" }],
    },
  ],
  accounts: [
    {
      key: "checking",
      name: "Everyday Checking",
      startingBalance: { amount: 250000, date: "2026-09-01" },
    },
    {
      key: "card",
      name: "Travel Card",
      startingBalance: { amount: -12050, date: "2026-09-01" },
    },
    {
      key: "savings",
      name: "Rainy Day Savings",
      startingBalance: { amount: 100000, date: "2026-09-01" },
    },
    {
      key: "brokerage",
      name: "Index Fund Brokerage",
      offBudget: true,
      startingBalance: { amount: 1000000, date: "2026-09-01" },
    },
    {
      key: "wallet",
      name: "Old Cash Wallet",
      startingBalance: { amount: 4000, date: "2026-09-01" },
      closeAtEnd: true,
    },
  ],
  transactions: [
    // September: the wallet's history, then it is emptied and closed.
    {
      account: "wallet",
      date: "2026-09-10",
      amount: -1999,
      payee: "Corner Market",
      category: "groceries",
    },
    {
      account: "wallet",
      date: "2026-09-30",
      amount: -2001,
      transferTo: "checking",
      notes: "Emptying the wallet",
    },
    // Found after closing: a closed account that holds -5.00, so the
    // totals' closed-account filters change the numbers.
    {
      account: "wallet",
      date: "2026-09-20",
      amount: -500,
      payee: "Corner Market",
      category: "groceries",
      afterClose: true,
    },
    // October.
    {
      account: "checking",
      date: "2026-10-01",
      amount: 320000,
      payee: "Acme Payroll",
      category: "salary",
    },
    {
      account: "checking",
      date: "2026-10-03",
      amount: -1999,
      payee: "Corner Market",
      category: "groceries",
    },
    {
      account: "checking",
      date: "2026-10-05",
      amount: -EIGHT_115,
      payee: "Corner Market",
      category: "groceries",
    },
    {
      account: "checking",
      date: "2026-10-06",
      amount: -ONE_005,
      payee: "Corner Market",
      category: "groceries",
    },
    {
      account: "checking",
      date: "2026-10-10",
      amount: -6000,
      payee: "Big Box Store",
      splits: [
        { amount: -4500, category: "household", notes: "Shelves" },
        { amount: -1500, category: "dining", notes: "Food court" },
      ],
    },
    {
      account: "checking",
      date: "2026-10-12",
      amount: -50000,
      transferTo: "savings",
    },
    {
      account: "checking",
      date: "2026-10-20",
      amount: -12050,
      transferTo: "card",
      notes: "Card payment",
    },
    {
      account: "card",
      date: "2026-10-07",
      amount: -1999,
      payee: "Corner Market",
      category: "groceries",
      reconciled: true,
    },
    {
      account: "card",
      date: "2026-10-15",
      amount: -2500,
      payee: "Hardware Hut",
      category: "household",
      cleared: false,
    },
    // November.
    {
      account: "checking",
      date: "2026-11-02",
      amount: -100000,
      transferTo: "brokerage",
      category: "investments",
    },
    {
      account: "brokerage",
      date: "2026-11-15",
      amount: 2575,
      payee: "Index Fund Dividend",
    },
  ],
  prefs: {
    defaultCurrencyCode: "EUR",
    numberFormat: "dot-comma",
    currencySymbolPosition: "after",
    currencySpaceBetweenAmountAndSymbol: "true",
  },
  // Due today, posts automatically: opening the budget must not post it.
  dueSchedules: [
    {
      name: "Gym membership",
      account: "checking",
      payee: "Iron Gym",
      amount: -12345,
    },
  ],
};

export const USER_B: SeedBudget = {
  name: "User B Personal",
  encrypted: true,
  prefs: { defaultCurrencyCode: "JPY" },
  groups: [{ name: "Everyday", categories: [{ key: "food", name: "Food" }] }],
  accounts: [
    {
      key: "main",
      name: "Main Account",
      startingBalance: { amount: 80000, date: "2026-09-01" },
    },
    {
      key: "fund",
      name: "Emergency Fund",
      offBudget: true,
      startingBalance: { amount: 300000, date: "2026-09-01" },
    },
  ],
  transactions: [
    {
      account: "main",
      date: "2026-10-04",
      amount: -4250,
      payee: "Bakery",
      category: "food",
    },
    // A split whose children (-2500) don't add up to its parent
    // (-3000), which Actual's API allows: the balance follows the
    // parent, as Actual's app does; the rows are the children.
    {
      account: "main",
      date: "2026-10-20",
      amount: -3000,
      payee: "Market Hall",
      splits: [
        { amount: -1000, category: "food" },
        { amount: -1500, category: "food" },
      ],
    },
    // Made after the upload, so it reaches the adapter as a sync
    // message (encrypted, as the budget is by then).
    {
      account: "main",
      date: "2026-10-18",
      amount: -1250,
      payee: "City Transit",
      category: "food",
      notes: "Bus pass",
      afterUpload: true,
    },
  ],
};

/** The right answers for user A's budget. */
export const USER_A_EXPECTED = {
  /** Every account, by name, as the adapter reports it. */
  accounts: [
    // 250000 + 2001 (from the wallet) + 320000 - 1999 - 812 - 100
    // - 6000 - 50000 - 12050 - 100000
    {
      name: "Everyday Checking",
      offBudget: false,
      closed: false,
      balance: 401040,
    },
    // 1000000 + 100000 (from checking) + 2575
    {
      name: "Index Fund Brokerage",
      offBudget: true,
      closed: false,
      balance: 1102575,
    },
    // 4000 - 1999 - 2001
    // 4000 - 1999 - 2001 - 500 (after closing)
    { name: "Old Cash Wallet", offBudget: false, closed: true, balance: -500 },
    // 100000 + 50000 (from checking)
    {
      name: "Rainy Day Savings",
      offBudget: false,
      closed: false,
      balance: 150000,
    },
    // -12050 - 1999 - 2500 + 12050 (from checking)
    { name: "Travel Card", offBudget: false, closed: false, balance: -4499 },
  ],
  /** Everyday Checking, 2026-10-01 to 2026-10-31, splits inlined. */
  checkingOctober: {
    // 320000, -1999, -812, -100, -4500 and -1500 (the split's
    // children, not the -6000 parent), -50000, -12050. The +2001 from
    // the wallet is on 2026-09-30, the day before the range.
    amounts: [-50000, -12050, -4500, -1999, -1500, -812, -100, 320000],
    // 320000 - 1999 - 812 - 100 - 4500 - 1500 - 50000 - 12050
    sum: 249039,
  },
  /**
   * The sidebar's totals. The only split's children add up to its
   * parent, so they equal the sums of the balances above. The closed
   * wallet's -500 is in `closed` only: counted in the others, on
   * budget would be 546041 and all 1648616.
   */
  totals: {
    // 401040 + 150000 - 4499
    onBudget: 546541,
    offBudget: 1102575,
    // 546541 + 1102575
    all: 1649116,
    closed: -500,
  },
  /** The balances as Actual's app writes them: euros, "dot-comma", after. */
  formatted: {
    "Everyday Checking": "4.010,40\u202F€",
    "Index Fund Brokerage": "11.025,75\u202F€",
    "Old Cash Wallet": "-5,00\u202F€",
    "Rainy Day Savings": "1.500,00\u202F€",
    "Travel Card": "-44,99\u202F€",
  },
  /** What 8.115 and 1.005 become in Actual, in cents. */
  eight115: 812,
  one005: 100,
} as const;

/** The right answers for user B's budget. */
export const USER_B_EXPECTED = {
  accounts: [
    { name: "Emergency Fund", offBudget: true, closed: false, balance: 300000 },
    // 80000 - 4250 - 3000 (the split's parent) - 1250
    { name: "Main Account", offBudget: false, closed: false, balance: 71500 },
  ],
  /**
   * The sidebar's totals count split children, not parents: Main
   * Account's split is -2500 here, -3000 in its balance.
   */
  totals: {
    // 80000 - 4250 - 1000 - 1500 - 1250
    onBudget: 72000,
    offBudget: 300000,
    // 72000 + 300000
    all: 372000,
    closed: 0,
  },
  /** In yen: hundredths stored, no decimals shown. */
  formatted: {
    "Emergency Fund": "¥3,000",
    "Main Account": "¥715",
  },
  /** Main Account, October, splits inlined: the children, not -3000. */
  mainOctober: {
    amounts: [-4250, -1500, -1250, -1000],
  },
} as const;
