# transport

Speaks MCP to the client: stdio, and later Streamable HTTP. Every
request goes the plan's whole path, in order: `auth/` turns it into a
principal or a refusal, `principals/` maps that principal to its
credential and budgets (or refuses it), and only then does the
principal's worker run the tool from `tools/`. No shortcut from auth
to tools.

Knows MCP, nothing about people or Actual.
