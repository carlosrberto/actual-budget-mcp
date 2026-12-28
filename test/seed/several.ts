// Four small budgets, for two people who have two each (decision 0036).
// Both people call theirs "Home" and "Shop", and both of a person's have an
// account and a category of the same name, so that only the ids and the
// amounts say whose, and which, an answer is about. The tests change them.

import type { SeedBudget } from "./model.js";

function small(name: string, balance: number, encrypted = false): SeedBudget {
  return {
    name,
    ...(encrypted ? { encrypted: true } : {}),
    prefs: { defaultCurrencyCode: "USD" },
    groups: [{ name: "Daily", categories: [{ key: "food", name: "Food" }] }],
    accounts: [
      {
        key: "checking",
        name: "Checking",
        startingBalance: { amount: balance, date: "2026-10-01" },
      },
    ],
    transactions: [],
  };
}

export const USER_K_HOME = small("User K First", 1010100);
/** Encrypted: its password is its own, and its person's other has none. */
export const USER_K_SHOP = small("User K Second", 2020200, true);
export const USER_L_HOME = small("User L First", 3030300);
export const USER_L_SHOP = small("User L Second", 4040400);
/**
 * User P's, added and removed on the page (e2e/page-budgets.ts), which
 * changes them; a key each, as Actual's app makes one.
 */
export const USER_P_HOME = small("User P First", 5050500);
export const USER_P_SHOP = small("User P Second", 6060600);
