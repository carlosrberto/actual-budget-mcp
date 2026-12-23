# actual-budget-mcp

> [!WARNING]
> **Early, and not finished.** What works today: one person on their own
> machine, and several people on one server with a token each, both from
> Claude Code. **Signing in with OAuth** is built and tested against two
> providers, but no real client has been tried with it yet, ChatGPT
> included. claude.ai has worked through an OAuth proxy in front. Until
> 1.0, the tools, the configuration and the files may change in any minor
> release, without a migration path; the
> [releases](https://github.com/carlosrberto/actual-budget-mcp/releases)
> say what did. This warning goes with 1.0.

An [MCP](https://modelcontextprotocol.io) server for
[Actual Budget](https://actualbudget.org) that several people can share:
each person reaches only their own budgets, with their own Actual
credentials, from the AI client they use. It only reads, unless you
[turn writes on](docs/writes.md) for a person: then five more
[tools](docs/tools.md) can add, change and delete transactions, one at a time.
Each person's budget is opened by a process of their own, which alone holds
their key.

## Where to start

| you are | start here |
| --- | --- |
| one person, with Claude Code on your machine | [Claude Code over stdio](docs/clients/claude-code.md#over-stdio-for-yourself) |
| setting it up for several people | [`tokens`](docs/auth/tokens.md), or [`oidc`](docs/auth/oidc.md) for them to sign in; then [the container](docs/container.md) if you like |
| tired of adding people by hand | with `oidc`, [a page where they enroll themselves](docs/enrolling.md#set-it-up) |
| someone who was told to enroll on a page | [Enrolling](docs/enrolling.md#enrolling) |
| someone who was given a token | [Claude Code](docs/clients/claude-code.md#over-http-with-a-token), or [claude.ai and the Claude apps](docs/clients/claude.md) (not tried with a token yet) |
| someone who was told to sign in | your client's page: [Claude Code](docs/clients/claude-code.md#over-http-signing-in), [claude.ai and the Claude apps](docs/clients/claude.md#signing-in-with-oauth), [ChatGPT](docs/clients/chatgpt.md) |
| not sure which | [How the server knows who is asking](docs/auth/README.md) |

Before you connect anything, read [Privacy](docs/privacy.md): what a tool
returns goes to your AI provider, wherever the server runs. All the pages
are listed in [docs/](docs/README.md), and what is being built, in what
order, in [the plan](docs/plans/v1-server.md).

## License

[MIT](LICENSE).
