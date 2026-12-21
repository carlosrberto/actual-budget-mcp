// BudgetAccess over the adapter's BudgetSource: open, use, close, one
// read at a time. Each read opens a fresh copy, so every answer has
// every change synced to the server so far; once open, the adapter
// syncs nothing more (decision 0004), so a copy kept open would go
// stale. The adapter holds one reader at a time, hence the queue.

import type { BudgetReader, BudgetSource } from "../actual/index.js";
import type { BudgetAccess, BudgetView } from "./types.js";

/** The reader's reads only, so a tool can't close what it was lent. */
function viewOf(reader: BudgetReader): BudgetView {
  return {
    accounts: () => reader.accounts(),
    accountTotals: () => reader.accountTotals(),
    format: () => reader.format(),
    transactions: (range) => reader.transactions(range),
  };
}

export function budgetAccess(source: BudgetSource): BudgetAccess {
  let queue: Promise<unknown> = Promise.resolve();
  return {
    read<T>(use: (budget: BudgetView) => Promise<T>): Promise<T> {
      const run = async () => {
        const reader = await source.open();
        try {
          return await use(viewOf(reader));
        } finally {
          await reader.close();
        }
      };
      const result = queue.then(run, run);
      // The next read waits for this one, whether it worked or not.
      queue = result.catch(() => undefined);
      return result;
    },
  };
}
