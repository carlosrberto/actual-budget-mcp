# 0006. The MCP SDK is v2: `@modelcontextprotocol/server`, not `sdk` 1.x

Date: 2026-12-21
Status: accepted

Refines [0001](0001-typescript-on-node.md), which named
`@modelcontextprotocol/sdk` (1.32.x); the rest of 0001 stands.
Refined by [0012](0012-stateless-http-on-node-http.md): HTTP is stateless, on `node:http`.

## Context

Phase 2 is the first code to use the MCP SDK. Checked on 2026-12-21
from npm and the packages' READMEs:

- `@modelcontextprotocol/sdk` 1.32.3 says it is "the maintenance line":
  it implements the spec up to 2025-11-25, gets no 2026-07-28 support,
  and gets bug and security fixes "for at least six months after the
  v2 release (2026-07-27)": until 2027-01-27 at least, with no end
  date promised after that.
- v2, "the current stable release", ships as separate packages:
  `@modelcontextprotocol/server` and `@modelcontextprotocol/client`
  (2.6.0, from the same repository). It serves the 2026-07-28 spec and
  every earlier revision: its `SUPPORTED_PROTOCOL_VERSIONS` are
  2025-11-25, 2025-06-18, 2025-03-26, 2024-11-05 and 2024-10-07, and
  `serveStdio` picks the era from the client's first message, so over
  stdio a 2025-era client (`initialize`) is served as with v1. Over
  HTTP it is not quite the same; see Consequences.
- The server package depends on `zod` ^4.2, `@opentelemetry/api` and
  its own `core`; no Express, Hono or HTTP code for a stdio server.

## Decision

- The server uses `@modelcontextprotocol/server`, pinned exactly
  (2.6.0); the tests use `@modelcontextprotocol/client` at the same
  version, as a dev dependency.
- `zod` is a direct dependency at the version the SDK resolves (4.6.7),
  so there is one copy.
- The end-to-end suite connects over both eras: 2025 (`initialize`, as
  Claude Code and the others connect today) and 2026-07-28.

## Alternatives

- **`@modelcontextprotocol/sdk` 1.32.x, as 0001 said.** Works with
  today's clients, but only fixes are promised, and only to
  2027-01-27, about a month after this phase: the migration would
  likely come before v1 of this server ships, and HTTP (phase 5) and
  OAuth (phase 7) would be built twice.

## Consequences

- The v2 APIs differ from most examples online, which are v1: read the
  v2 docs and the installed package's source, as AGENTS.md says.
- **Over HTTP, 2025-era clients are served statelessly by default.**
  Read in `@modelcontextprotocol/server` 2.6.0
  (`dist/createMcpHandler-*.d.mts`), by the phase 2 review:
  `createMcpHandler` serves 2025-era HTTP traffic through a stateless
  fallback only: one server per request, no `Mcp-Session-Id` session,
  and `GET` and `DELETE` answered `405`. Keeping sessions means wiring
  `WebStandardStreamableHTTPServerTransport` by hand behind
  `isLegacyRequest`. The old HTTP+SSE transport (`SSEServerTransport`)
  is not in the package at all. A tools-only, read-only server needs
  neither sessions nor server-sent notifications, so stateless should
  do; phase 5 decides, and checks it with each client in scope.
- HTTP (phase 5) uses v2's `createMcpHandler` or a framework adapter
  (`@modelcontextprotocol/express`, `/node`), decided then; 0001's
  "Express" stands until that phase says otherwise.
- The SDK's default diagnostics logger is `console`, whose `debug`
  writes to stdout, the MCP channel over stdio: the server always
  passes its own logger.
