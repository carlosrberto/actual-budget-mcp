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

In phase 2 there is one person over stdio, so there is no auth yet:
`main.ts` wires the one person's budget straight in.
