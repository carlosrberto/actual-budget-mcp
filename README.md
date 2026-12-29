# actual-budget-mcp

> [!NOTE]
> **Under active development.** Until 1.0, the tools, the configuration and
> the files may change in any minor release. The
> [releases](https://github.com/carlosrberto/actual-budget-mcp/releases)
> say what changed.

An [MCP](https://modelcontextprotocol.io) server for [Actual
Budget](https://actualbudget.org) that several users can share. MCP is the
protocol that lets an AI app use other programs. You ask your AI app about
your money, and it answers from your budget.

It can also change the budget for you, such as adding a transaction, moving
budgeted money or reconciling an account, once the server's admin (you, if you
run it for yourself) turns that on for that budget: until then, it only reads.
Each user reaches only their own budgets, with their own Actual credentials,
and a separate process opens each user's budget.

## What it can do

Ask in your own words. For example:

- "How much did I spend on food by month this year, without holidays?"
- "What's left for groceries?"
- "What bills are coming up?"
- "Check this statement against my checking account."

And, where changes are turned on:

- "I paid the rent today."
- "Move 50 from holidays to groceries."
- "The gym went up to 45."

[More examples](docs/tools.md#what-to-ask) are in the docs.

**Read tools**, for everyone:

| tool | returns |
| --- | --- |
| `list_budgets` | your budgets, and which can be changed; only for a user with several |
| `list_accounts` | accounts and their balances |
| `get_net_worth` | assets, debts and net worth, month by month, and each account's balance |
| `get_budget_month` | one budget month: what's left to budget, and each category's budgeted, spent and balance |
| `list_budget_months` | the months in the budget, with their totals |
| `get_category_trend` | one category over time, or several side by side, with monthly averages |
| `list_categories` | category groups and their categories |
| `get_spending_summary` | spending over a period, by category, group, payee or account, and by month; all of it, or only some of these |
| `search_transactions` | transactions, filtered by date, account, category, group, payee, text or amount, or the uncategorized ones |
| `list_payees` | payees, optionally filtered by name |
| `list_schedules` | scheduled payments: what's due, missed or coming up |
| `get_account_reconciliation` | whether an account matches its bank: cleared and uncleared balances, what isn't reconciled yet, and when it last was |
| `get_statement_comparison` | a bank statement's lines against an account: which match, which are missing, which are doubtful |

A user with [several budgets](docs/tools.md#with-several-budgets) uses
them all through one connection, and says which in each question.

**Write tools**, off by default. The server's admin
[turns them on](docs/writes.md) for each budget. Each call makes one
change:

| tool | does |
| --- | --- |
| `create_transaction` | adds a transaction, splits included |
| `create_statement_transactions` | adds what a bank statement has and the account hasn't, up to 100 at once, cleared |
| `create_transfer` | adds a transfer between two of your accounts, in Actual only |
| `update_transaction` | changes a transaction's account, date, amount, payee or notes |
| `update_transaction_category` | sets or clears the category of a transaction, or of one line of a split |
| `update_transactions_cleared` | marks transactions cleared or uncleared, a whole statement's in one call |
| `reconcile_account` | locks an account's cleared transactions, if they add up to the bank's balance |
| `delete_transaction` | deletes a transaction; there's no undo |
| `update_budget_month_amounts` | sets what's budgeted for categories in a month, one or several |
| `move_budgeted_amount` | moves budgeted money from one category to another |
| `update_transaction_schedule` | links a transaction to the schedule it paid, or unlinks it |
| `create_schedule_payment` | adds the transaction that pays a schedule's next day |
| `update_schedule` | changes a schedule's amount or dates |
| `update_schedule_next_date` | skips a schedule's next day |
| `create_schedule` | creates a scheduled payment, income or transfer |

When you leave out the category or the notes of a transaction it adds, your
own rules in Actual [may fill them in](docs/writes.md#what-your-rules-fill-in),
and the answer says so.

[docs/tools.md](docs/tools.md) has the details: what each tool takes, signs,
what each answer leaves out.

## Where to start

| I want to | read |
| --- | --- |
| use it alone, with an AI app on my computer | [Single user](docs/setup/single-user.md): about ten minutes, with Claude Code, Claude Desktop, Codex, Cursor, VS Code or another app |
| share it with a few users of Claude Code | [Multiple users with access tokens](docs/setup/tokens.md): a container, behind HTTPS |
| use it with ChatGPT or claude.ai, or have users sign in | [Multiple users with sign-in](docs/setup/sign-in.md): the same, and a sign-in provider |
| find out which of these is for me | [Which setup is for me?](docs/setup/README.md) |
| have an AI agent set it up | [With an AI agent](docs/setup/agent.md): what to paste, and what stays yours to do |
| connect to a server someone else runs | [Claude Code](docs/clients/claude-code.md), [claude.ai and the Claude apps](docs/clients/claude.md) or [ChatGPT](docs/clients/chatgpt.md) |
| enroll on a page someone sent me | [Enroll on a page you were sent](docs/enroll-yourself.md) |
| fix something that doesn't work | [Troubleshooting](docs/troubleshooting.md) |

You need an Actual server of version 26.12 or later, with your budget synced
to it.

The server follows the MCP standard, so it should work with any AI app that
supports it, though only the apps above have a guide. The app has to run the
server on your own machine (stdio), or connect to one over HTTPS, with an
access token or by signing in.

The same docs, in order and with a search, are at
<https://actual-budget-mcp.carlosroberto.dev>, for the latest release.
Every setting is in [Settings](docs/settings.md).
[docs/](docs/README.md) indexes every page, and
[the plans](docs/plans/README.md) cover what's still being built.

## Privacy

What a tool returns goes to your AI provider, wherever the server runs.
Over HTTP, the server's admin can read everyone's budget. Read
[Privacy](docs/privacy.md) before you connect anything.

## License

[MIT](LICENSE).
