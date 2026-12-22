// User E's budget: thousands of rows and hundreds of payees, for what
// only shows at size (case 18 of "The seed budget",
// docs/plans/v1-server.md): pages, totals over every match, an answer's
// size. The rows follow a rule, so the answers are worked out from it.

import type { SeedBudget, SeedTransaction } from "./model.js";

const ROWS = 4000;
const PAYEES = 500;

/** Row n: -(100 + n mod 7) cents, on day 1 + n mod 28, to one of the shops. */
function row(n: number): SeedTransaction {
  const pad = (value: number) => String(value).padStart(2, "0");
  return {
    account: "main",
    date: `2025-${pad(1 + (n % 12))}-${pad(1 + (n % 28))}`,
    amount: -(100 + (n % 7)),
    payee: `Shop ${String(n % PAYEES).padStart(3, "0")}`,
    category: "things",
  };
}

export const USER_E: SeedBudget = {
  name: "User E History",
  prefs: { defaultCurrencyCode: "EUR" },
  groups: [{ name: "All", categories: [{ key: "things", name: "Things" }] }],
  accounts: [
    {
      key: "main",
      name: "Main",
      startingBalance: { amount: 1000000, date: "2025-01-01" },
    },
  ],
  transactions: Array.from({ length: ROWS }, (_, n) => row(n)),
  inBulk: true,
};

export const USER_E_EXPECTED = {
  rows: ROWS,
  payees: PAYEES,
  // 4000 * 100, and 571 whole weeks of 0+1+...+6 = 21, then 0+1+2.
  total: -(400000 + 571 * 21 + 3),
  /** Shop 007: rows 7, 507, ..., 3507. n mod 7 is 0,3,6,2,5,1,4,0. */
  shop007: { count: 8, total: -(800 + 21) },
} as const;
