// BudgetAccess over a BudgetSource: open, use, close. Each read opens a
// fresh copy, so every answer has every change synced to the server so
// far; once open, the adapter syncs nothing more (decision 0004), so a
// copy kept open would go stale. One read at a time is the source's
// job, not this one's: the server's source queues all of a person's
// reads, however many accesses ask (src/principals/worker-source.ts).

import type { BudgetReader, BudgetSource } from "../actual/index.js";
import type { BudgetAccess, BudgetView } from "./types.js";

/** The reader's reads only, so a tool can't close what it was lent. */
function viewOf(reader: BudgetReader): BudgetView {
  return {
    accounts: () => reader.accounts(),
    accountTotals: () => reader.accountTotals(),
    format: () => reader.format(),
    transactions: (range) => reader.transactions(range),
    categoryGroups: () => reader.categoryGroups(),
    payees: () => reader.payees(),
    budgetMonths: () => reader.budgetMonths(),
    budgetMonth: (month) => reader.budgetMonth(month),
    schedules: (through) => reader.schedules(through),
  };
}

export function budgetAccess(source: BudgetSource): BudgetAccess {
  return {
    async read<T>(use: (budget: BudgetView) => Promise<T>): Promise<T> {
      const reader = await source.open();
      try {
        return await use(viewOf(reader));
      } finally {
        await reader.close();
      }
    },
  };
}
