// What counts as spending, decided once for every tool that adds it up.
//
// Actual's own spending report (26.12.0, spending-spreadsheet.ts in
// packages/desktop-client/src/components/reports/spreadsheets/) counts
// every row of an on-budget account that isn't in an income category,
// splits as their children, uncategorized rows too, refunds netted.
// This is the same, but for transfers. There, the two sides of one
// between on-budget accounts cancel out, but only when both fall in
// the period; and an uncategorized one to an off-budget account counts.
// Here a transfer is never spending, unless it has a category and its
// other account is off budget: the budget page counts that one too.
// What an account started with is not spending either.

import type { Account, CategoryGroup, Transaction } from "../actual/index.js";

export type Flow =
  | "spending"
  | "income"
  | "starting-balance"
  | "off-budget"
  /** Between two accounts of the same side of the budget. */
  | "transfer"
  /** To or from an off-budget account, with no category. */
  | "uncategorized-transfer";

/** Tells what a transaction is, given the budget it is in. */
export function flowIn(
  accounts: readonly Account[],
  groups: readonly CategoryGroup[],
): (row: Transaction) => Flow {
  const offBudget = new Set(
    accounts.filter((account) => account.offBudget).map(({ id }) => id),
  );
  const income = new Set(
    groups
      .flatMap((group) => group.categories)
      .filter((category) => category.income)
      .map(({ id }) => id),
  );
  return (row) => {
    if (offBudget.has(row.accountId)) return "off-budget";
    if (row.startingBalance) return "starting-balance";
    if (row.transferId !== null || row.transferAccountId !== null) {
      const leaves =
        row.transferAccountId !== null && offBudget.has(row.transferAccountId);
      if (!leaves) return "transfer";
      if (row.categoryId === null) return "uncategorized-transfer";
    }
    if (row.categoryId !== null && income.has(row.categoryId)) return "income";
    return "spending";
  };
}

export function sumOf(rows: readonly { readonly amount: number }[]): number {
  return rows.reduce((sum, row) => sum + row.amount, 0);
}
