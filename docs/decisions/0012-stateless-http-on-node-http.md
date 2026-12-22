# 0012. HTTP is stateless, on `node:http`, and checks everything before the body

Date: 2026-12-21
Status: accepted

Refines [0001](0001-typescript-on-node.md), which chose Express, and
closes what [0006](0006-mcp-sdk-v2.md) left to phase 5: sessions, and
the framework.
Refined by [0017](0017-origins-have-their-own-setting.md): an `Origin`
can also be allowed by itself, without being a `Host`.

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
- **A refusal is answered in full before the connection closes.** What
  is left of the body is read and thrown away first, up to 1 MiB or 2
  seconds: closing on a client still sending resets the connection, and
  it may see that instead of the 401 or the 413. Past those limits, and
  for a body over the limit that didn't declare its size, it still may.
- **`Host` must be a known name:** this machine's (`localhost`,
  `127.0.0.1`, `[::1]`) or one in `ACTUAL_HTTP_ALLOWED_HOSTS`. That is
  what stops DNS rebinding, where the browser sends no foreign `Origin`.
  `Origin`, when there is one, must be one of the same names. There are
  no CORS headers: no page on another site is a client.
- **A 401 carries `WWW-Authenticate: Bearer`,** with
  `error="invalid_token"` only if there was a token (RFC 6750, 3.1), and
  no `resource_metadata`: this mode has no authorization server, and
  the metadata paths are 404. `oidc` (phase 7) is an addition: a mode of
  `ACTUAL_AUTH_MODE` (`src/auth/index.ts`, `AUTH_MODES` in
  `src/config.ts`), with its own variables, its own challenges for the
  401 and the 403, and the JSON documents it publishes. The transport
  knows none of the modes. `main.ts` names none either, but hands them
  what they need of the outside world (`AuthDeps`): only reading a file
  now, so `oidc` will add a fetch and a clock there.
- **Limits:** 256 KiB a body (413), 10 seconds for the headers and 30
  for the whole request (408).
- **No stream to hear of changes.** `subscriptions/listen` is refused,
  and `tools.listChanged` is false: the tools never change while the
  server runs. An open stream would outlive the token that opened it.
- **The log never waits.** Anyone can cause a line, so over HTTP a
  stderr nobody reads must not stop the server: with the synchronous
  log of the stdio form, 700 requests without a token held everyone up
  for 160 seconds. Lines that don't fit wait in memory, up to 256 KiB,
  then are dropped and counted (`src/log/deferred.ts`). They are flushed
  before an exit, for a second at most.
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
  is bounded, and only that person's. It is slow when Actual accepts
  connections and never answers: measured with a 40-second read timeout,
  21 reads were taken, 5 more were `busy`, and one timed out every 40
  seconds, so the last waits about 13 minutes (20 at the default 60
  seconds).
- A server-to-client feature (sampling, list changes) would need this
  looked at again.
- Refusals aren't rate-limited here. A token can't be guessed; a flood,
  and the log it makes when something does read it, is the proxy's to
  stop.
- None of this holds when stderr is a terminal, of any kind: Node writes
  to one synchronously. If nothing reads it (paused with Ctrl-S, or a
  container given a tty whose log reader stalls), the server stops at a
  log line once it is full, and SIGTERM doesn't end it. So a server
  over HTTP logs to a file or a pipe, and a container gets no tty.
