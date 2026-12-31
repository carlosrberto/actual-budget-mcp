// A BudgetReader, and a BudgetEditor, for unit tests: whatever a test doesn't give fails
// when read, so a test says what it relies on, and a read added to the
// interface is added here once, not in every test; the changes follow
// from their list. Only tests import it.

import { changesThrough } from "../actual/change-kinds/index.js";
import type { BudgetEditor } from "../actual/editable.js";
import type { BudgetReader } from "../actual/types.js";

export function fakeReader(reads: Partial<BudgetReader> = {}): BudgetReader {
  const unused = () => Promise.reject(new Error("not read by this test"));
  return {
    accounts: unused,
    accountTotals: unused,
    format: unused,
    transactions: unused,
    categoryGroups: unused,
    deletedCategories: unused,
    deletedCategoryGroups: unused,
    payees: unused,
    deletedPayees: unused,
    rules: unused,
    budgetMonths: unused,
    budgetMonth: unused,
    schedules: unused,
    automations: unused,
    rehearseAutomations: unused,
    accountReconciliation: unused,
    close: async () => undefined,
    ...reads,
  };
}

export function fakeEditor(given: Partial<BudgetEditor> = {}): BudgetEditor {
  return {
    ...fakeReader(),
    ...changesThrough(() =>
      Promise.reject(new Error("not changed by this test")),
    ),
    ...given,
  };
}
