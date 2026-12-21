// The Actual adapter's public surface. Code outside src/actual/ imports
// from here, never from @actual-app/api. The one exception is
// format.ts, which code that must not load Actual's library (the
// tools, so phase 4 can run them away from it) imports directly: it
// imports nothing of the library.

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
