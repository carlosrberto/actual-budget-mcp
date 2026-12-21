// The Actual adapter's public surface. Code outside src/actual/ imports
// from here, never from @actual-app/api.

export { ActualError, type ActualErrorCode } from "./errors.js";
export { createLocalBudgetSource, type LocalSourceOptions } from "./local.js";
export type {
  Account,
  ActualConnection,
  ActualCredential,
  BudgetReader,
  BudgetSource,
  Transaction,
  TransactionRange,
} from "./types.js";
