# transport

Speaks MCP to the client: stdio, or Streamable HTTP. Every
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
  arguments or answers.
- `sdk-logger.ts`: the logger always passed to the SDK, whose default
  writes `debug` to stdout.
- `stdio.ts` serves it over stdio with the SDK's `serveStdio`, which
  serves both the 2025 protocol and 2026-07-28.
- `http.ts` serves it over HTTP, stateless, on `/mcp`
  ([decision 0012](../../docs/decisions/0012-stateless-http-on-node-http.md)):
  checks `Host`, `Origin` and the path, asks the `access` it is given
  who may go on, and only then lets the SDK's handler read the body.

Over HTTP, `src/http-access.ts` is that `access`: the auth mode, then
the pool, then one handler per person over their source.

Over stdio there is one person and no auth mode: `main.ts` takes
the principal from the configuration, asks the pool (`principals/`) for
their source, and wires it in; the log it hands the server names that
principal.
