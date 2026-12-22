// User H's budget, changed by e2e/writes-user-h.test.ts alone: what an
// update or a delete must get right or refuse, room for new splits and
// transfers, and schedules due today that post by themselves, which a
// payment of them must keep from posting (decision 0030).

import type { SeedBudget } from "./model.js";

/** What each schedule due today would post, on Checking. */
export const USER_H_DUE = {
  /** Paid by a plain transaction. */
  rent: -4321,
  /** Paid by a split. */
  box: -5432,
  /** A transfer to Savings. */
  saving: -6543,
  /** Paid by nobody: that it is posted shows that the schedules ran. */
  gym: -1987,
} as const;

export const USER_H: SeedBudget = {
  name: "User H Edits",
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
      category: "fun",
      notes: "two seats",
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
        { amount: -1000, category: "food", notes: "snacks" },
        { amount: -2000, category: "fun", notes: "a game" },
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
  ],
  dueSchedules: [
    {
      name: "Rent",
      account: "checking",
      payee: "Landlord",
      amount: USER_H_DUE.rent,
    },
    {
      name: "Weekly box",
      account: "checking",
      payee: "Farm Box",
      amount: USER_H_DUE.box,
    },
    {
      name: "To savings",
      account: "checking",
      transferTo: "savings",
      amount: USER_H_DUE.saving,
    },
    {
      name: "Gym",
      account: "checking",
      payee: "Gym",
      amount: USER_H_DUE.gym,
    },
  ],
  // A split asked for is divided as asked, whatever the rule says.
  splitRules: [{ payee: "Toy Shop", categories: ["food", "fun"] }],
};
