// BudgetAccess over the adapter's BudgetSource: open, use, close, one
// read at a time. Each read opens a fresh copy, so every answer has
// every change synced to the server so far; once open, the adapter
// syncs nothing more (decision 0004), so a copy kept open would go
// stale. The adapter holds one reader at a time, hence the queue.

import type { BudgetReader, BudgetSource } from "../actual/index.js";
import type { BudgetAccess } from "./types.js";

export function budgetAccess(source: BudgetSource): BudgetAccess {
  let queue: Promise<unknown> = Promise.resolve();
  return {
    read<T>(use: (reader: BudgetReader) => Promise<T>): Promise<T> {
      const run = async () => {
        const reader = await source.open();
        try {
          return await use(reader);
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
