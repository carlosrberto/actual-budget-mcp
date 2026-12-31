// What each tool that changes the budget is asked when all of them are run
// in turn, over the fake budget of change-tool.ts. A tool added to the
// registry fails those tests until it has a line here.

import { AUTOMATION, KEY, ROW_ID, RULE } from "./change-tool.js";
import { SCHEDULE_ID } from "./schedules.js";

const CURRENT = {
  account: "Account checking",
  date: "2026-12-01",
  amountCents: -1250,
  payee: null,
  category: null,
  notes: null,
};

const FOOD = { name: "Food", group: "Daily", hidden: false };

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
  update_transaction_schedule: {
    transactionId: ROW_ID,
    schedule: "Rent",
    currentSchedule: null,
  },
  update_schedule: {
    schedule: SCHEDULE_ID,
    current: {
      amount: { kind: "exact", amount: "-90" },
      dates: { repeats: { frequency: "monthly", start: "2026-01-05" } },
    },
    changes: { amount: { kind: "exact", amount: "-95" } },
  },
  create_schedule_payment: {
    schedule: "Rent",
    dueDate: "2027-01-05",
    date: "2026-12-20",
    requestKey: KEY,
  },
  update_schedule_next_date: { schedule: "Rent", skipDate: "2027-01-05" },
  create_schedule: {
    name: "Streaming",
    account: "Account checking",
    payee: "Café Olé",
    amount: { kind: "exact", amount: "-12" },
    dates: { once: "2027-02-01" },
    requestKey: KEY,
  },
  create_budget_automation: {
    category: "Food",
    automation: {
      kind: "fixed-amount",
      amount: "400",
      starting: "2026-12-01",
    },
    currentAutomations: [],
  },
  delete_budget_automation: {
    category: "Food",
    automation: AUTOMATION.id,
    currentAutomations: [AUTOMATION.id],
  },
  apply_budget_automations: {
    month: "2026-12",
    categories: [{ category: "Food", currentAmount: "300", newAmount: "400" }],
  },
  create_category: { name: "Books", group: "Daily" },
  update_category: {
    category: "Food",
    current: FOOD,
    changes: { name: "Groceries" },
  },
  create_category_group: { name: "Trips" },
  update_category_group: {
    group: "Daily",
    current: { name: "Daily", hidden: false },
    changes: { hidden: true },
  },
  delete_category_group: {
    group: "Daily",
    current: { name: "Daily", hidden: false },
  },
  create_rule: {
    conditions: [{ field: "payee", op: "is", value: "Café Olé" }],
    actions: [{ does: "set-category", value: "Food" }],
  },
  update_rule: {
    rule: RULE.id,
    current: RULE.text,
    changes: { stage: "pre" },
  },
  merge_payees: {
    keep: "Café Olé",
    merge: ["Corner Market"],
    transactionCount: 2,
  },
  delete_rule: { rule: RULE.id, current: RULE.text },
  delete_category: { category: "Food", current: FOOD, transferTo: "Clubs" },
};

export function changeArgsOf(tool: string): Record<string, unknown> {
  const args = ARGS[tool];
  if (args === undefined) throw new Error(`${tool} has no line in ARGS`);
  return args;
}
