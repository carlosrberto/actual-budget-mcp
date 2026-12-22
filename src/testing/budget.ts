// A small invented budget for the answer builders' unit tests: two
// on-budget accounts, one off budget, one closed. Only tests import it.

import { budgetFormatFromPrefs } from "../actual/format.js";
import type { Account, CategoryGroup, Payee } from "../actual/types.js";

export const USD = budgetFormatFromPrefs({ defaultCurrencyCode: "USD" });

const account = (id: string, flags: Partial<Account> = {}): Account => ({
  id,
  name: `Account ${id}`,
  offBudget: false,
  closed: false,
  balance: 0,
  ...flags,
});

export const ACCOUNTS: readonly Account[] = [
  account("checking"),
  account("card"),
  account("pension", { offBudget: true }),
  account("old", { closed: true }),
];

const category = (id: string, name: string, hidden = false) => ({
  id,
  name,
  income: false,
  hidden,
});

export const GROUPS: readonly CategoryGroup[] = [
  {
    ...category("daily", "Daily"),
    categories: [category("food", "Food"), category("pets", "Pets", true)],
  },
  {
    ...category("past", "Past", true),
    categories: [category("clubs", "Clubs")],
  },
  {
    ...category("in", "Income"),
    income: true,
    categories: [{ ...category("salary", "Salary"), income: true }],
  },
];

export const PAYEES: readonly Payee[] = [
  { id: "p1", name: "Corner Market", transferAccountId: null },
  { id: "p2", name: "Café Olé", transferAccountId: null },
  { id: "p3", name: "Account card", transferAccountId: "card" },
];
