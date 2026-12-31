// Which tool is for what: the part of the server's instructions that is
// about the tools (the rest is src/transport/mcp-server.ts). Every client
// reads it on every connection, so it says only what choosing between
// tools needs, and leaves each tool's own rules to its description.
//
// A line is given only to someone who has every tool it names in
// backticks, so nobody is told of a tool they don't have. guide.test.ts
// holds the names to the registry: a renamed tool, or a new one nobody
// mentions, fails there.
//
// The lines are in order of need, as a client may cut the end: Claude Code
// before 2.1.296 reads 2,048 characters, of which what comes before these
// takes under 700 (decision 0036). So what keeps a change right comes early,
// and last what the tools' own descriptions say too.

import type { Tool } from "./types.js";

export const GUIDE: readonly string[] = [
  "The person has several budgets: every tool but `list_budgets` takes one, by its name, as `budget`. If they didn't say which, ask, never guess; and don't add up amounts of two budgets unless they ask.",
  "What was spent in a period is `get_spending_summary`; don't add up `search_transactions`, which finds single ones.",
  "`list_accounts`, `list_categories` and `list_payees` give the names and ids other tools take.",
  "Before `create_transaction`, or any other change, look up what it names with those, and an existing transaction with `search_transactions`.",
  "A payment is `create_transaction`, once, with `splits` if it is divided among categories. If it sounds like a bill or repeats (rent, power, a subscription), look in `list_schedules` first: if there, use `create_schedule_payment`. Unsure of the category? Leave it out: the person's rules may fill it in.",
  "Money moved between the person's own accounts is `create_transfer`, once, never two transactions.",
  "Use the narrowest tool: `update_transaction_category` for a category, `update_transactions_cleared` for the cleared state, all in one call, `update_transaction` for the account, day, amount, payee or notes. Correct a transaction, don't delete and add it again: `delete_transaction` can't be undone.",
  "A bank statement is `get_statement_comparison`, then, with the person's yes, `create_statement_transactions` for what is missing, all in one call: never line by line.",
  "What is left to spend in a month is `get_budget_month`; categories over several months, `get_category_trend`; months side by side, `list_budget_months`.",
  "What a category's automations would budget is `list_budget_automations`.",
  "Balances now are `list_accounts`; what the person has and owes over time, `get_net_worth`; what is due, `list_schedules`.",
  "Whether an account matches its bank is `get_account_reconciliation`, with the bank's balance as the person says it: ask, never copy `clearedBalance`. If it doesn't match, ask for a statement and compare it with `get_statement_comparison`.",
  "Once it matches, `reconcile_account`. Adding the difference, as a cleared `create_transaction`, is the last step, when nothing explains it and the person agrees.",
  "What is budgeted is changed by `update_budget_month_amounts`, or `move_budgeted_amount` from one category to another.",
  "Of automations, `create_budget_automation` and `delete_budget_automation` change what a category has; none runs by itself: `apply_budget_automations` budgets them in a month.",
  "Of a schedule, `update_schedule` changes the amount or the days from now on, `update_schedule_next_date` skips only the next day, `create_schedule` plans a new one, and `update_transaction_schedule` links a payment that is in the account already. None deletes one: that is done in Actual.",
  "Categories are changed by `create_category`, `update_category` and `delete_category`, their groups by `create_category_group`, `update_category_group` and `delete_category_group`. Offer hiding before deleting.",
  "Payees that are one, by the person's word, are merged by `merge_payees`, for good.",
  "The rules that fill in new transactions are `list_rules`.",
  "`create_rule`, `update_rule` and `delete_rule` change the rules, never the transactions there are.",
];

const NAME = /`([a-z]+(?:_[a-z]+)+)`/g;

/** The tools a text names in backticks. */
export function toolsNamedIn(text: string): readonly string[] {
  return [...text.matchAll(NAME)].map((match) => match[1] ?? "");
}

/** The lines true of these tools, as one text; empty when there is none. */
export function guideFor(tools: readonly Pick<Tool, "name">[]): string {
  const given = new Set(tools.map(({ name }) => name));
  return GUIDE.filter((line) =>
    toolsNamedIn(line).every((name) => given.has(name)),
  ).join(" ");
}
