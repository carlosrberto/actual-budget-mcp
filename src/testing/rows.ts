// A transaction for unit tests, plain unless a test says otherwise.
// Only tests import it.

import type { Transaction } from "../actual/types.js";

let count = 0;

export function row(fields: Partial<Transaction>): Transaction {
  count += 1;
  return {
    id: `t${count}`,
    accountId: "checking",
    date: "2026-10-10",
    amount: -100,
    payeeId: null,
    categoryId: null,
    notes: null,
    transferId: null,
    transferAccountId: null,
    parentId: null,
    parentNotes: null,
    parentAmount: null,
    cleared: true,
    reconciled: false,
    startingBalance: false,
    isSplit: false,
    schedule: null,
    ...fields,
  };
}
