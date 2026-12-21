# 0012. HTTP is stateless, on `node:http`, and checks everything before the body

Date: 2026-12-21
Status: accepted

Refines [0001](0001-typescript-on-node.md), which chose Express, and
closes what [0006](0006-mcp-sdk-v2.md) left to phase 5: sessions, and
the framework.

## Context

The SDK (`@modelcontextprotocol/server` 2.6.0) implements the MCP
specification 2026-07-28 and serves 2025-era clients too. Its
`createMcpHandler` takes a web `Request` and gives a `Response`. It
checks no token, `Host` or `Origin`: its documentation leaves them to
the caller. Both revisions of the specification were read, 2025-11-25
and 2026-07-28 (Transports; Authorization):

- servers MUST validate `Origin`, and answer a bad one with 403;
- a missing or invalid token MUST get a 401, and never comes in the
  URL's query;
- authorization is optional, and what it describes is OAuth: the
  metadata a `resource_metadata` challenge points to names an
  authorization server.

## Decision

- **Stateless.** Each request gets an MCP server of its own, for both
  protocol eras, and there are no sessions: `GET` and `DELETE` are 405.
  The tools only answer; nothing is ever sent unasked. So there is no
  session id to steal or to tie to a person, and each request proves who
  it is from.
- **One SDK handler per person,** made on first use over that person's
  budget source alone. The SDK is never told who is asking, so mixing
  people up in it isn't possible.
- **`node:http` and `@modelcontextprotocol/node`,** the SDK's own
  adapter. One path and four checks don't need a framework.
- **The order is: `Host`, `Origin`, path, token, person; then the
  body.** An unauthenticated request is refused on its headers alone.
- **`Host` must be a known name:** this machine's (`localhost`,
  `127.0.0.1`, `[::1]`) or one in `ACTUAL_HTTP_ALLOWED_HOSTS`. That is
  what stops DNS rebinding, where the browser sends no foreign `Origin`.
  `Origin`, when there is one, must be one of the same names. There are
  no CORS headers: no page on another site is a client.
- **A 401 carries `WWW-Authenticate: Bearer`,** with
  `error="invalid_token"` only if there was a token (RFC 6750, 3.1), and
  no `resource_metadata`: this mode has no authorization server, and
  the metadata paths are 404. `oidc` (phase 7) brings its own challenge
  through the same interface.
- **Limits:** 256 KiB a body (413), 10 seconds for the headers and 30
  for the whole request (408), 16 open subscription streams a person.
- **Answers are streamed** (`responseMode: "sse"`), so a read waiting
  its turn sends a comment every 15 seconds, and no proxy gives up on it.
- **It listens on 127.0.0.1 by default,** as the specification asks of
  a local server, and speaks plain HTTP: TLS is the reverse proxy's job.
- **No budget is opened at start.** Over stdio a bad key stops the
  server, which serves only that person. Here it would stop everyone, so
  each person's failure stays theirs, and is in the log by its code.

## Alternatives

- **Express, as 0001 said.** The SDK's v2 no longer needs it, and its
  body parser and middleware order would be more to get right.
- **The adapter by hand.** About sixty lines of aborts and backpressure
  that the SDK maintains, at the price of `hono` as a dependency that
  isn't used at run time beyond its import.
- **Sessions for 2025-era clients.** State per client to bound, expire
  and bind to a person, for notifications this server never sends.
- **No `Host` check, only `Origin`.** The specification asks no more,
  but a rebound page's own requests are same-origin to the browser, and
  a `GET` then carries no `Origin`.

## Consequences

- A deployment must name itself in `ACTUAL_HTTP_ALLOWED_HOSTS`, and its
  proxy must pass the client's `Host` on, or every request is a 403.
- A client that goes away while its read waits doesn't take it out of
  the person's line; the read runs and its answer is dropped. The line
  is bounded, and only that person's.
- A server-to-client feature (sampling, list changes) would need this
  looked at again.
- Refusals aren't rate-limited here. A token can't be guessed; a flood
  is the proxy's to stop.
