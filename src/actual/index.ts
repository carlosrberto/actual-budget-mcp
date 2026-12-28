// The Actual adapter's public surface. Code outside src/actual/ imports
// from here, never from @actual-app/api. Importing a value from here
// loads Actual's library (through local.ts), so code that must not
// load it (the tools, so phase 4 can run them away from it, and the
// configuration, read before anything loads it) imports the modules
// that don't directly: format.ts, errors.ts, connection.ts,
// plain-data.ts and change-kinds/; and types from here. Lint keeps src/tools/ off local.ts and copies.ts.

export type { BudgetChanges } from "./change-kinds/index.js";
export {
  type ConnectionField,
  type ConnectionProblem,
  connectionProblem,
} from "./connection.js";
export { COPY_PREFIX, sweepStaleCopies } from "./copies.js";
export type { BudgetEditor, EditableSource } from "./editable.js";
export { ActualError, type ActualErrorCode } from "./errors.js";
export { budgetFormatFromPrefs, formatAmount } from "./format.js";
export { createBudgetList } from "./list-budgets.js";
export { createLocalBudgetSource, type LocalSourceOptions } from "./local.js";
export type {
  Account,
  AccountReconciliation,
  AccountTotals,
  ActualConnection,
  ActualCredential,
  Budgeted,
  BudgetedAmount,
  BudgetedChange,
  BudgetedMove,
  BudgetFormat,
  BudgetList,
  BudgetMonth,
  BudgetMonthAmounts,
  BudgetMonthCategory,
  BudgetMonthGroup,
  BudgetReader,
  BudgetSource,
  Category,
  CategoryChange,
  CategoryGroup,
  ClearedChange,
  ClearedTarget,
  Created,
  CreatedMany,
  EnvelopeMonth,
  KeyConnection,
  Linked,
  ListedBudget,
  NewPart,
  NewSchedule,
  NewTransaction,
  NewTransactions,
  NewTransfer,
  NumberFormat,
  Payee,
  ReconcileChange,
  Reconciled,
  Recurrence,
  Removed,
  RulesReport,
  Schedule,
  ScheduleAmount,
  ScheduleChanged,
  ScheduleCreated,
  ScheduleDates,
  ScheduleLink,
  ScheduleLinked,
  ScheduleNotChecked,
  ScheduleOccurrence,
  SchedulePaid,
  SchedulePayment,
  ScheduleRef,
  ScheduleSkip,
  ScheduleUpdate,
  TrackingMonth,
  Transaction,
  TransactionFields,
  TransactionRange,
  TransactionRemoval,
  TransactionState,
  TransactionUpdate,
  Transferred,
  Updated,
  Written,
} from "./types.js";
