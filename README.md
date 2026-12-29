# actual-budget-mcp

> [!NOTE]
> **Under active development.** Until 1.0, the tools, the configuration and
> the files may change in any minor release. The
> [releases](https://github.com/carlosrberto/actual-budget-mcp/releases)
> say what changed.

Connect Claude, ChatGPT or another AI app to [Actual
Budget](https://actualbudget.org). It answers from your own budget, and
changes it only if you let it.

actual-budget-mcp is an [MCP](https://modelcontextprotocol.io) server: MCP is
how an AI app uses other programs. You can invite others later. Each reaches
only their own budgets, with their own Actual credentials, and a separate
process opens each one's budget.

## What you can ask

Use your own words. About your budget:

- "How much do I have left for groceries this month?"
- "Where did most of my money go last month?"
- "How much do I usually spend on eating out?"
- "Which bills are due in the next two weeks?"
- "Here's my bank statement. Is anything missing in Actual?" (with the file
  attached)

With changes turned on:

- "I spent 24.50 at Corner Market today, on my credit card."
- "I paid 80 at the supermarket from checking: 60 for groceries and 20 for the
  house."
- "Move 50 from eating out to groceries."
- "I paid the rent today."
- "My gym now costs 45 a month. Update the scheduled payment."

The docs have [more examples](docs/tools.md#example-questions).

**Read-only tools**, always on:

| tool | returns |
| --- | --- |
| `list_budgets` | the user's budgets, and which can be changed; only with several budgets |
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

A user with [several budgets](docs/tools.md#several-budgets) reaches all of
them through one connection, and names the budget in each question.

**Write tools**, off by default. You [turn them on](docs/writes.md) for each
budget. Each call makes one change:

| tool | does |
| --- | --- |
| `create_transaction` | adds a transaction, splits included |
| `create_statement_transactions` | adds the missing lines of a bank statement, up to 100 at once, marked cleared |
| `create_transfer` | adds a transfer between two of your accounts, in Actual only |
| `update_transaction` | changes a transaction's account, date, amount, payee or notes |
| `update_transaction_category` | sets or clears the category of a transaction, or of one line of a split |
| `update_transactions_cleared` | marks transactions cleared or uncleared, up to a whole statement in one call |
| `reconcile_account` | locks an account's cleared transactions, if they add up to the bank's balance |
| `delete_transaction` | deletes a transaction; there's no undo |
| `update_budget_month_amounts` | sets what's budgeted for categories in a month, one or several |
| `move_budgeted_amount` | moves budgeted money from one category to another |
| `update_transaction_schedule` | links a transaction to the schedule it paid, or unlinks it |
| `create_schedule_payment` | pays a schedule's next day by adding its transaction |
| `update_schedule` | changes a schedule's amount or dates |
| `update_schedule_next_date` | skips a schedule's next day |
| `create_schedule` | creates a scheduled payment, income or transfer |

If you add a transaction without a category or notes, your own rules in Actual
[may fill them in](docs/tools.md#your-rules-in-actual). The answer tells you
when they did.

See [docs/tools.md](docs/tools.md) for the details of each tool.

## Where to start

Where is your AI app?

| your AI app is | set it up | what you need |
| --- | --- | --- |
| **on your computer:** Claude Code, Claude Desktop, Codex, the ChatGPT desktop app, Cursor, VS Code | [On your computer](docs/setup/on-your-computer.md) | Node 26 |
| **Claude Code, on several computers** | [On a server, with access tokens](docs/setup/tokens.md) | an always-on Linux machine with Docker; a domain name you own; ports 80 and 443 open to the internet |
| **on the web or your phone:** ChatGPT on the web, claude.ai, the Claude apps | [On a server, with sign-in](docs/setup/sign-in.md) | the same, plus about 1 GB of memory for a sign-in provider (the guide sets one up) |

For all of them you need an Actual server of version 26.12 or later. Other
apps with MCP support should work too: see [Choose your
setup](docs/setup/README.md). You can also [have an AI agent do
it](docs/setup/agent.md).

The docs for the latest release are at
<https://actual-budget-mcp.carlosroberto.dev>, with search. In this
repository, [docs/](docs/README.md) lists every page,
[Settings](docs/settings.md) every setting, and [the
plans](docs/plans/README.md) cover what's still being built.

## Who sees your budget

Every answer goes to the company behind your AI app, wherever the server runs.
If you invite others, you can read and change their budgets, because the
server holds their keys. Read [Who sees your budget](docs/privacy.md) before
you connect anything.

## License

[MIT](LICENSE).
