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
// takes about 520 (decision 0036). So what keeps a change right comes early,
// and last what the tools' own descriptions say too.

import type { Tool } from "./types.js";

export const GUIDE: readonly string[] = [
  "The person has several budgets: every tool but `list_budgets` takes one, by its name, as `budget`. If they didn't say which, ask, never guess; and don't add up amounts of two budgets unless they ask.",
  "What was spent in a period is `get_spending_summary`; don't add up `search_transactions`, which finds single ones.",
  "`list_accounts`, `list_categories` and `list_payees` give the names and ids other tools take.",
  "Before `create_transaction`, or any other change, look up what it names with those, and an existing transaction with `search_transactions`; then show the person what will change, and wait for their yes.",
  "A payment is `create_transaction`, once, with `splits` if it is divided among categories; money moved between the person's own accounts is `create_transfer`, once, never two transactions.",
  "Use the narrowest tool: `update_transaction_category` for a category alone, `update_transactions_cleared` for the cleared state, all of a statement's in one call, `update_transaction` for the account, day, amount, payee or notes. Correct a transaction, don't delete and add it again: `delete_transaction` can't be undone.",
  "A bank statement is `get_statement_comparison`, then, with the person's yes, `create_statement_transactions` for what is missing, all in one call: never line by line.",
  "Categories over several months are `get_category_trend`; what is left to spend in a month, `get_budget_month`; months side by side, `list_budget_months`.",
  "Balances now are `list_accounts`; what the person has and owes over time, `get_net_worth`; what is due, `list_schedules`.",
  "Whether an account matches its bank is `get_account_reconciliation`, with the bank's balance as the person says it: ask, never copy `clearedBalance`. A statement's lines are compared with `get_statement_comparison`.",
  "If the account matches its bank, `reconcile_account`; if not, only with the person's yes add the difference first, a cleared `create_transaction`.",
  "What is budgeted is changed by `update_budget_month_amounts`, or `move_budgeted_amount` from one category to another.",
  "A payment that a schedule expects is `create_schedule_payment` or, if it is in the account already, `update_transaction_schedule`. What it costs or when it falls is `update_schedule`; `update_schedule_next_date` skips its next day, and `create_schedule` plans a new one.",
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
