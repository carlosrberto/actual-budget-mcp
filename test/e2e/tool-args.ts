// What each tool of the registry is asked when all of them are run in
// turn. A tool added to the registry fails those tests until it has a
// line here.

const ARGS: Record<string, Record<string, unknown>> = {
  list_accounts: {},
  get_budget_month: { month: "2026-10" },
  get_spending_summary: { start: "2026-10-01", end: "2026-10-31" },
  search_transactions: { text: "Café" },
  list_schedules: {},
  get_category_trend: {
    category: "Groceries",
    start: "2026-09",
    end: "2026-11",
  },
  get_net_worth: { start: "2026-09", end: "2026-11" },
  list_categories: {},
  list_budget_months: { start: "2026-09", end: "2026-11" },
  list_payees: {},
  get_account_reconciliation: {
    account: "Checking",
    bankBalance: "-1.00",
  },
  get_statement_comparison: {
    account: "Checking",
    lines: [{ date: "2026-10-05", amount: "-5.00" }],
  },
  list_budget_automations: { month: "2026-11" },
  list_rules: {},
};

export function argsOf(tool: string): Record<string, unknown> {
  const args = ARGS[tool];
  if (args === undefined) throw new Error(`${tool} has no line in ARGS`);
  return args;
}
