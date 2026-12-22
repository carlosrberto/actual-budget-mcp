// User F's budget: the one the tests change (decision 0019), so that no
// other test's answers depend on it. It has what a change must get right
// or refuse: accounts on and off budget and closed, a transfer within the
// budget and one out of it, a split, a rule that would change what is
// asked, and a schedule due today that a sync would post.

import type { SeedBudget } from "./model.js";

/** What the schedule due today would post. */
export const USER_F_DUE = -4321;

export const USER_F: SeedBudget = {
  name: "User F Writes",
  prefs: { defaultCurrencyCode: "USD" },
  groups: [
    {
      name: "Daily",
      categories: [
        { key: "food", name: "Food" },
        { key: "fun", name: "Fun" },
        { key: "home", name: "Home" },
      ],
    },
  ],
  accounts: [
    {
      key: "checking",
      name: "Checking",
      startingBalance: { amount: 100000, date: "2026-10-01" },
    },
    {
      key: "savings",
      name: "Savings",
      startingBalance: { amount: 50000, date: "2026-10-01" },
    },
    {
      key: "house",
      name: "House",
      offBudget: true,
      startingBalance: { amount: 900000, date: "2026-10-01" },
    },
    {
      key: "old",
      name: "Old Account",
      startingBalance: { amount: 1000, date: "2026-10-01" },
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
      notes: "weekly",
    },
    {
      account: "checking",
      date: "2026-11-04",
      amount: -1800,
      payee: "Cinema",
    },
    {
      account: "checking",
      date: "2026-11-05",
      amount: -7000,
      transferTo: "savings",
    },
    {
      account: "checking",
      date: "2026-11-06",
      amount: -9000,
      transferTo: "house",
    },
    {
      account: "checking",
      date: "2026-11-07",
      amount: -3000,
      payee: "Department Store",
      splits: [
        { amount: -1000, category: "food", notes: "snacks" },
        { amount: -2000, category: "fun", notes: "a game" },
      ],
    },
    {
      account: "house",
      date: "2026-11-08",
      amount: 1500,
      payee: "Appraiser",
    },
  ],
  dueSchedules: [
    {
      name: "Due today",
      account: "checking",
      payee: "Landlord",
      amount: USER_F_DUE,
    },
  ],
  payeeRules: [{ payee: "Corner Market", category: "fun" }],
};
