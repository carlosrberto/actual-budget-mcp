// The Actual adapter's public surface. Code outside src/actual/ imports
// from here, never from @actual-app/api. Importing a value from here
// loads Actual's library (through local.ts), so code that must not
// load it (the tools, so phase 4 can run them away from it) imports
// the two modules that don't directly: format.ts and errors.ts; and
// types from here. Lint keeps src/tools/ off local.ts and copies.ts.

export { COPY_PREFIX, sweepStaleCopies } from "./copies.js";
export { ActualError, type ActualErrorCode } from "./errors.js";
export { budgetFormatFromPrefs, formatAmount } from "./format.js";
export { createLocalBudgetSource, type LocalSourceOptions } from "./local.js";
export type {
  Account,
  AccountTotals,
  ActualConnection,
  ActualCredential,
  BudgetFormat,
  BudgetReader,
  BudgetSource,
  NumberFormat,
  Transaction,
  TransactionRange,
} from "./types.js";
