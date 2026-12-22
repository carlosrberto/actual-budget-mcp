# 0017. An `Origin` is allowed by a setting of its own

Date: 2026-12-22
Status: accepted

Refines [0012](0012-stateless-http-on-node-http.md), where one list of
names, `ACTUAL_HTTP_ALLOWED_HOSTS`, answers for both `Host` and `Origin`.

## Context

The MCP specification (2026-07-28 and 2025-11-25, Transports, Security)
has a server refuse a request whose `Origin` it doesn't allow, and ours
allows only the names it is reached by. That is right for a browser page,
but a client that calls from its provider's servers may name its own
website there. Anthropic lists an overly strict `Origin` check among the
[causes of a failed connection](https://claude.com/docs/connectors/building/testing.md).
Neither its docs nor OpenAI's say which `Origin` their clients send, or
whether they send one (read on 2026-12-22).

Until now such a site had to be added to the list of names. That also
allowed it as a `Host`, with any scheme and any port.

## Decision

- **`ACTUAL_HTTP_ALLOWED_ORIGINS`** lists the websites a request may come
  from, besides the server's own names. It is empty by default.
- **Each entry is a whole origin** (`https://client.example.com`),
  compared as text with the header: scheme, host and port. No wildcard,
  no path, not `null`.
- **It says nothing about `Host`,** and the names in
  `ACTUAL_HTTP_ALLOWED_HOSTS` are still allowed as origins, as before.
- **No client's origin is allowed by default.** We don't know what they
  send, and a guess in the code would stay there unnoticed. The log says
  `origin-not-allowed`, and the docs say what to set then.

## Alternatives

- **Keep one list.** It allows more than is meant, and reads as if the
  server were reached by the client's name.
- **Allow `https://claude.ai` and `https://chatgpt.com` always.** A guess,
  and it puts two products in a server that takes any MCP client.
- **No check when there is a token.** A page on another site can't have
  the token, so the check adds little in the auth modes there are. But
  the specification requires it whatever the auth.
- **Only have the proxy drop the header.** It still works, but asks for a
  proxy that can, and turns the check off for everyone.

## Consequences

- Allowing an origin doesn't let a page on it use the server from a
  browser: there are still no CORS headers, so the browser stops it.
- Whoever connects a client that sends an `Origin` learns it from a
  refusal: the log names the reason, not the value, as it is the
  client's text.
