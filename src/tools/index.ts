// The tools the server offers: the one place a new tool is added. Each
// is its own module, built with defineTool, and knows nothing of its
// neighbours, MCP or auth.

import { budgetMonths } from "./budget-months.js";
import { categoryTrend } from "./category-trend.js";
import { getBudgetMonth } from "./get-budget-month.js";
import { getSchedules } from "./get-schedules.js";
import { listAccounts } from "./list-accounts.js";
import { listCategories } from "./list-categories.js";
import { listPayees } from "./list-payees.js";
import { netWorth } from "./net-worth.js";
import { searchTransactions } from "./search-transactions.js";
import { spendingSummary } from "./spending-summary.js";
import type { Tool } from "./types.js";

export const TOOLS: readonly Tool[] = [
  listAccounts,
  getBudgetMonth,
  spendingSummary,
  searchTransactions,
  getSchedules,
  categoryTrend,
  netWorth,
  listCategories,
  budgetMonths,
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
