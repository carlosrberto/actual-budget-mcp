// User G's budget, changed by the tests as user F's is: in yen, which has
// no decimals, and end-to-end encrypted, so a change goes up encrypted.

import type { SeedBudget } from "./model.js";

export const USER_G: SeedBudget = {
  name: "User G Writes",
  encrypted: true,
  prefs: { defaultCurrencyCode: "JPY" },
  groups: [{ name: "Daily", categories: [{ key: "food", name: "Food" }] }],
  accounts: [
    {
      key: "wallet",
      name: "Wallet",
      startingBalance: { amount: 1000000, date: "2026-10-01" },
    },
  ],
  transactions: [
    {
      account: "wallet",
      date: "2026-11-03",
      amount: -71500,
      payee: "Noodle Bar",
    },
  ],
};
