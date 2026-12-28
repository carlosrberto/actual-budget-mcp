// What each tool that changes the budget is asked when all of them are run
// in turn, over the fake budget of change-tool.ts. A tool added to the
// registry fails those tests until it has a line here.

import { KEY, ROW_ID } from "./change-tool.js";

const CURRENT = {
  account: "Account checking",
  date: "2026-12-01",
  amountCents: -1250,
  payee: null,
  category: null,
  notes: null,
};

const ARGS: Record<string, Record<string, unknown>> = {
  create_transaction: {
    account: "Account checking",
    date: "2026-12-20",
    amount: "12.5",
    direction: "out",
    requestKey: KEY,
  },
  create_statement_transactions: {
    account: "Account checking",
    transactions: [
      { date: "2026-12-20", amount: "-12.5" },
      { date: "2026-12-21", amount: "30" },
    ],
    requestKey: KEY,
  },
  create_transfer: {
    from: "Account checking",
    to: "Account card",
    date: "2026-12-20",
    amount: "12.5",
    requestKey: KEY,
  },
  update_transaction: {
    transactionId: ROW_ID,
    current: CURRENT,
    changes: { notes: "bread" },
  },
  update_transaction_category: {
    transactionId: ROW_ID,
    category: "Food",
    currentCategory: null,
  },
  update_transactions_cleared: {
    cleared: true,
    transactions: [
      { transactionId: ROW_ID, date: "2026-12-01", amountCents: -1250 },
    ],
  },
  reconcile_account: {
    account: "Account checking",
    bankBalance: "1",
    toLockCount: 1,
  },
  delete_transaction: { transactionId: ROW_ID, current: CURRENT },
  update_budget_month_amounts: {
    month: "2026-12",
    categories: [{ category: "Food", amount: "400", currentAmount: "300" }],
  },
  move_budgeted_amount: {
    month: "2026-12",
    from: "Food",
    to: "Pets",
    amount: "50",
    fromBudgeted: "300",
    toBudgeted: "0",
  },
};

export function changeArgsOf(tool: string): Record<string, unknown> {
  const args = ARGS[tool];
  if (args === undefined) throw new Error(`${tool} has no line in ARGS`);
  return args;
}
