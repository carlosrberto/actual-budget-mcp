// A BudgetReader for unit tests: whatever a test doesn't give fails
// when read, so a test says what it relies on, and a read added to the
// interface is added here once, not in every test. Only tests import it.

import type { BudgetReader } from "../actual/types.js";

export function fakeReader(reads: Partial<BudgetReader> = {}): BudgetReader {
  const unused = () => Promise.reject(new Error("not read by this test"));
  return {
    accounts: unused,
    accountTotals: unused,
    format: unused,
    transactions: unused,
    categoryGroups: unused,
    payees: unused,
    budgetMonths: unused,
    budgetMonth: unused,
    schedules: unused,
    close: async () => undefined,
    ...reads,
  };
}
