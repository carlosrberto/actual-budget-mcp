// User J's budget, changed by e2e/writes-user-j.test.ts alone: a payee for
// each thing a rule can do to a new transaction, of which only an empty
// category and empty notes may be filled in (decision 0037).

import type { SeedBudget } from "./model.js";

/** What each schedule due today would post, on Checking. */
export const USER_J_DUE = {
  /** Paid by a transaction that a rule fills in too. */
  rent: -4321,
  /** Paid by nobody: that it is posted shows that the schedules ran. */
  gym: -1987,
} as const;

const start = (amount: number) => ({ amount, date: "2026-10-01" });
const FOOD = { op: "set", field: "category", value: { category: "food" } };

export const USER_J: SeedBudget = {
  name: "User J Rules",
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
    {
      key: "house",
      name: "House",
      offBudget: true,
      startingBalance: start(900000),
    },
  ],
  transactions: [],
  dueSchedules: [
    {
      name: "Rent",
      account: "checking",
      payee: "Landlord",
      amount: USER_J_DUE.rent,
    },
    {
      name: "Gym",
      account: "checking",
      payee: "Gym",
      amount: USER_J_DUE.gym,
    },
  ],
  rules: [
    {
      payee: "Corner Market",
      actions: [FOOD, { op: "append-notes", value: "#groceries" }],
    },
    { payee: "Landlord", actions: [FOOD] },
    {
      payee: "Garage",
      actions: [
        { op: "set", field: "amount", value: -1 },
        { op: "set", field: "date", value: "2020-01-01" },
        FOOD,
      ],
    },
    {
      payee: "Kiosk",
      actions: [
        { op: "set", field: "account", value: { account: "savings" } },
        FOOD,
      ],
    },
    {
      payee: "Chemist",
      actions: [
        { op: "set", field: "payee", value: { payee: "Corner Shop" } },
        { op: "set", field: "cleared", value: true },
        FOOD,
      ],
    },
    // The second matches only once the first has changed the payee.
    {
      payee: "Old Bakery",
      pre: true,
      actions: [{ op: "set", field: "payee", value: { payee: "New Bakery" } }],
    },
    {
      payee: "New Bakery",
      actions: [{ op: "set", field: "category", value: { category: "fun" } }],
    },
    { payee: "Junk Mail", actions: [FOOD, { op: "delete-transaction" }] },
    {
      payee: "Piggy Bank",
      actions: [
        FOOD,
        { op: "set", field: "payee", value: { payeeOfAccount: "savings" } },
      ],
    },
    {
      payee: "Power Company",
      actions: [
        FOOD,
        {
          op: "set",
          field: "notes",
          value: "",
          // What Actual keeps of its failure may quote the budget.
          options: { formula: "=1/0" },
        },
      ],
    },
  ],
  splitRules: [{ payee: "Toy Shop", categories: ["food", "fun"] }],
};
