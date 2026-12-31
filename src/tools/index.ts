// The tools the server offers: the one place a new tool is added, to
// TOOLS if it reads and to CHANGE_TOOLS if it changes the budget. Each
// is its own module, built with defineTool, and knows nothing of its
// neighbours, MCP or auth.

import { applyBudgetAutomations } from "./apply-budget-automations.js";
import { createBudgetAutomation } from "./create-budget-automation.js";
import { createCategory } from "./create-category.js";
import { createCategoryGroup } from "./create-category-group.js";
import { createRule } from "./create-rule.js";
import { createSchedule } from "./create-schedule.js";
import { createSchedulePayment } from "./create-schedule-payment.js";
import { createStatementTransactions } from "./create-statement-transactions.js";
import { createTransaction } from "./create-transaction.js";
import { createTransfer } from "./create-transfer.js";
import type { ChangeDeps, ChangeTool } from "./define-change.js";
import { deleteBudgetAutomation } from "./delete-budget-automation.js";
import { deleteCategory } from "./delete-category.js";
import { deleteCategoryGroup } from "./delete-category-group.js";
import { deleteRule } from "./delete-rule.js";
import { deleteTransaction } from "./delete-transaction.js";
import { getAccountReconciliation } from "./get-account-reconciliation.js";
import { getBudgetMonth } from "./get-budget-month.js";
import { getCategoryTrend } from "./get-category-trend.js";
import { getNetWorth } from "./get-net-worth.js";
import { getSpendingSummary } from "./get-spending-summary.js";
import { getStatementComparison } from "./get-statement-comparison.js";
import { listAccounts } from "./list-accounts.js";
import { listBudgetAutomations } from "./list-budget-automations.js";
import { listBudgetMonths } from "./list-budget-months.js";
import { listCategories } from "./list-categories.js";
import { listPayees } from "./list-payees.js";
import { listRules } from "./list-rules.js";
import { listSchedules } from "./list-schedules.js";
import { mergePayees } from "./merge-payees.js";
import { moveBudgetedAmount } from "./move-budgeted-amount.js";
import { reconcileAccount } from "./reconcile-account.js";
import { searchTransactions } from "./search-transactions.js";
import type { Tool } from "./types.js";
import { updateBudgetMonthAmounts } from "./update-budget-month-amounts.js";
import { updateCategory } from "./update-category.js";
import { updateCategoryGroup } from "./update-category-group.js";
import { updateRule } from "./update-rule.js";
import { updateSchedule } from "./update-schedule.js";
import { updateScheduleNextDate } from "./update-schedule-next-date.js";
import { updateTransaction } from "./update-transaction.js";
import { updateTransactionCategory } from "./update-transaction-category.js";
import { updateTransactionSchedule } from "./update-transaction-schedule.js";
import { updateTransactionsCleared } from "./update-transactions-cleared.js";

export const TOOLS: readonly Tool[] = [
  listAccounts,
  getBudgetMonth,
  getSpendingSummary,
  searchTransactions,
  listSchedules,
  getCategoryTrend,
  getNetWorth,
  listCategories,
  listBudgetMonths,
  listPayees,
  getAccountReconciliation,
  getStatementComparison,
  listBudgetAutomations,
  listRules,
];

/** The tools that change the budget: only for a person whose writes are on. */
export const CHANGE_TOOLS: readonly ChangeTool[] = [
  createTransaction,
  createStatementTransactions,
  createTransfer,
  updateTransactionCategory,
  updateTransactionsCleared,
  reconcileAccount,
  updateTransaction,
  deleteTransaction,
  updateBudgetMonthAmounts,
  moveBudgetedAmount,
  updateTransactionSchedule,
  updateSchedule,
  createSchedulePayment,
  updateScheduleNextDate,
  createSchedule,
  createBudgetAutomation,
  deleteBudgetAutomation,
  applyBudgetAutomations,
  createCategory,
  updateCategory,
  deleteCategory,
  createCategoryGroup,
  updateCategoryGroup,
  deleteCategoryGroup,
  createRule,
  updateRule,
  deleteRule,
  mergePayees,
];

/**
 * One budget's tools. `changes` is what the tools that change the budget
 * need, null when its writes are off: then there are none. Someone with
 * several budgets has these for each, as one list (several-budgets.ts).
 */
export function toolsFor(changes: ChangeDeps | null): readonly Tool[] {
  if (changes === null) return TOOLS;
  return [...TOOLS, ...CHANGE_TOOLS.map((tool) => tool(changes))];
}

export { budgetAccess, editAccess } from "./budget-access.js";
export { guideFor } from "./guide.js";
export { type BudgetTools, toolsOfSeveral } from "./several-budgets.js";
export type {
  BudgetAccess,
  BudgetView,
  Tool,
  ToolContext,
  ToolHints,
} from "./types.js";
export { ToolFailure } from "./types.js";
export { createUsedKeys, type UsedKeys } from "./used-keys.js";
