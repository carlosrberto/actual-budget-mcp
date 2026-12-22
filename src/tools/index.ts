// The tools the server offers: the one place a new tool is added. Each
// is its own module, built with defineTool, and knows nothing of its
// neighbours, MCP or auth.

import { getBudgetMonth } from "./get-budget-month.js";
import { getCategoryTrend } from "./get-category-trend.js";
import { getNetWorth } from "./get-net-worth.js";
import { getSpendingSummary } from "./get-spending-summary.js";
import { listAccounts } from "./list-accounts.js";
import { listBudgetMonths } from "./list-budget-months.js";
import { listCategories } from "./list-categories.js";
import { listPayees } from "./list-payees.js";
import { listSchedules } from "./list-schedules.js";
import { searchTransactions } from "./search-transactions.js";
import type { Tool } from "./types.js";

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
];

export { budgetAccess } from "./budget-access.js";
export type {
  BudgetAccess,
  BudgetView,
  Tool,
  ToolContext,
  ToolHints,
} from "./types.js";
export { ToolFailure } from "./types.js";
