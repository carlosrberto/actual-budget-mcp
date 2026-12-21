# transport

Speaks MCP to the client: stdio, and later Streamable HTTP. Every
request goes the plan's whole path, in order: `auth/` turns it into a
principal or a refusal, `principals/` maps that principal to its
credential and budgets (or refuses it), and only then does the
principal's worker run the tool from `tools/`. No shortcut from auth
to tools.

Knows MCP, nothing about people or Actual.

- `mcp-server.ts` builds an MCP server from the tool registry: each
  tool's schemas and hints, its answer as structured content and the
  same JSON as text, a `ToolFailure` as an `isError` result with its
  code and message. It logs tool, outcome and duration, never
  arguments or answers. It always passes the SDK a logger: the SDK's
  default writes `debug` to stdout.
- `stdio.ts` serves it over stdio with the SDK's `serveStdio`, which
  serves both the 2025 protocol and 2026-07-28.

Over stdio there is one person and no auth mode yet: `main.ts` takes
the principal from the configuration, asks the pool (`principals/`) for
their source, and wires it in; the log it hands the server names that
principal.
