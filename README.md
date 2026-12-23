# actual-budget-mcp

> [!WARNING]
> **Early, and not finished.** It works from Claude Code, over stdio or
> with a token, and from claude.ai, signing in with OAuth. ChatGPT is
> untried, and so is signing in from Claude Code directly. Until 1.0, the
> tools, the configuration and the files may change in any minor release,
> without a migration path; the
> [releases](https://github.com/carlosrberto/actual-budget-mcp/releases)
> say what did. This warning goes with 1.0.

An [MCP](https://modelcontextprotocol.io) server for
[Actual Budget](https://actualbudget.org) that several people can share.
You ask your AI client about your money, and it answers from your budget.
Each person reaches only their own budgets, with their own Actual
credentials, and a separate process opens each person's budget. It only
reads, unless whoever runs it turns writes on for a person.

## What it can do

Everyone gets the tools that read:

- accounts and net worth: `list_accounts`, `get_net_worth`;
- the budget: `get_budget_month`, `list_budget_months`,
  `get_category_trend`, `list_categories`;
- spending: `get_spending_summary`, `search_transactions`, `list_payees`;
- scheduled payments: `list_schedules`.

Five more change the budget, one transaction or transfer at a time:
`create_transaction` (splits too), `create_transfer`,
`update_transaction`, `update_transaction_category` and
`delete_transaction`. They are off until someone
[turns them on](docs/writes.md) for a person.

[The tools](docs/tools.md) says what each one answers.

## Where to start

| you are | start here |
| --- | --- |
| one person, with Claude Code on your machine | [Claude Code over stdio](docs/clients/claude-code.md#over-stdio-for-yourself) |
| setting it up for several people | [`tokens`](docs/auth/tokens.md), or [`oidc`](docs/auth/oidc.md) for them to sign in; run it from [the container](docs/container.md) or [the source](docs/install.md) |
| tired of adding people by hand | with `oidc`, [a page where they enroll themselves](docs/enrolling.md#set-it-up) |
| someone who was told to enroll on a page | [Enrolling](docs/enrolling.md#enrolling) |
| someone who was given a token | [Claude Code](docs/clients/claude-code.md#over-http-with-a-token), or [claude.ai and the Claude apps](docs/clients/claude.md#with-a-token-on-a-personal-plan) (not tried with a token yet) |
| someone who was told to sign in | your client's page: [Claude Code](docs/clients/claude-code.md#over-http-signing-in), [claude.ai and the Claude apps](docs/clients/claude.md#signing-in-with-oauth), [ChatGPT](docs/clients/chatgpt.md) |
| not sure which | [How the server knows who is asking](docs/auth/README.md) |

To run it, use [the published image](docs/container.md) or
[build it from the source](docs/install.md); its variables are in
[Settings](docs/settings.md). [docs/](docs/README.md) lists every page,
and [the plans](docs/plans/README.md) say what is still being built.

## Privacy

What a tool returns goes to your AI provider, wherever the server runs.
Over HTTP, whoever runs the server can read everyone's budget. Read
[Privacy](docs/privacy.md) before you connect anything.

## License

[MIT](LICENSE).
