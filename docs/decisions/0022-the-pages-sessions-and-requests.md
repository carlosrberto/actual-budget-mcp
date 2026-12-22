# 0022. The page signs in by itself, keeps sessions in memory, and trusts no form

Date: 2026-12-22
Status: accepted; taken by default, and confirmed by the user on #21

## Context

Until now the server had no login page, no cookie and no form (0016). A
browser sends a cookie by itself, so a page brings attacks that a bearer
token doesn't: forged requests, stolen or fixed sessions, framing, text from
others shown as markup. What is at stake is a person's Actual key being
replaced with the attacker's, or taken.

Read on 2026-12-22: OWASP's
[Session Management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)
and
[CSRF Prevention](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html)
cheat sheets, and OAuth's security practice,
[RFC 9700](https://www.rfc-editor.org/rfc/rfc9700.html).

## Decision

**Signing in** is the authorization code flow at the deployment's provider.

- **PKCE (S256), `state` and `nonce`, always,** with one exact redirect URI
  made from `ACTUAL_OIDC_PUBLIC_URL`. RFC 9700 (2.1.1) recommends PKCE even
  for a client with a secret. An `iss` in the answer must be our issuer.
- **`oauth4webapi` (3.8.9) does the protocol:** no dependencies, certified by
  the OpenID Foundation's tests, and written by the author of `jose`, which
  we have. The ID token's signature is checked too, with the keys and the
  algorithms of the `oidc` mode. The access token isn't used, nor kept; no
  refresh token is asked for.
- **A client of its own** at the provider, `ACTUAL_ENROLL_CLIENT_ID`, with a
  secret in a file unless it is a public one. If it is among the audiences
  that MCP requests are accepted for, the server refuses to start: the page's
  ID tokens would open budgets (0016).
- **What is remembered while someone is away signing in is in their cookie,**
  sealed with a key made at start, for 10 minutes. So nobody who hasn't
  signed in can fill the server's memory. The callback clears it, and takes
  each `state` once, as RFC 9700 (4.2.4) asks: the server remembers the ones
  it took for those 10 minutes, the last 10,000 at most. Past that, only the
  provider's refusal of a code used twice is left.

**A session** is 32 random bytes in a cookie, `__Host-abm-session`: `Secure`,
`HttpOnly`, `SameSite=Lax`, no `Domain`.

- **Made anew at each sign-in,** after the claims are checked; never taken
  from what the browser sent.
- **Kept in memory only,** by the hash of its value. It ends after 15 minutes
  unused, after an hour whatever happens, on signing out, when an admin
  disables or removes the person, and when the server stops. A person has at
  most 5, and the oldest goes first.
- **`Lax`, not `Strict`:** the page is reached by a redirect from the
  provider, on which a `Strict` cookie isn't sent. So `SameSite` isn't
  counted on, and no `GET` changes anything but the session itself.

**A change** is a `POST` that passes all of these, before its body is read
where it can be:

1. `Host` is the public address's. The page isn't served under another name,
   this machine's own included, unless the public address is one.
2. `Sec-Fetch-Site`, if sent, is `same-origin`; and `Origin` is exactly the
   public address's. An absent or `null` one is refused. The sites in
   `ACTUAL_HTTP_ALLOWED_ORIGINS` are for MCP clients, and mean nothing here.
3. A session.
4. A form (`application/x-www-form-urlencoded`) of at most 8 KiB, with the
   fields expected, each once.
5. The session's CSRF token, compared in constant time.

Whoever sends a body decides how long it takes. So once it is read, the
session must still be on, and the change still for that person.

A request with another site's `Origin` doesn't reach these: the HTTP
transport refuses it first, as it does for MCP (0012), with its own answer
rather than a page.

**An answer** never goes in a cache (`no-store`), can't be framed, and runs
no script: `Content-Security-Policy: default-src 'none'; style-src 'self';
form-action 'self'; base-uri 'none'; frame-ancestors 'none'`, and `nosniff`.
`X-Frame-Options: DENY` is for older browsers, and the opener and resource
policies are `same-origin`: another site gets no hold of the page's window.
`Referrer-Policy` is `same-origin`: with `no-referrer` a browser sends a
form's `Origin` as `null` ([Fetch](https://fetch.spec.whatwg.org/#append-a-request-origin-header)).
Signing in starts with a link, not a form, as some browsers apply
`form-action` to the redirect that follows
([MDN](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/form-action)).
All text is escaped by the one function that makes HTML; budget names and
people's names are others' text.

**A pasted key** is never sent back to the browser. Between pasting it and
picking a budget it is in the session's memory, for 10 minutes at most.

**Limits:** a person may have 5 keys checked in 10 minutes, one at a time, and
the server checks 4 at once for everyone. It trades 8 codes at once, each for
at most 5 seconds. Past any of these the answer is a 429 or a 503. None is by
network address: behind a proxy they are all the proxy's, and the proxy is
where to limit an address that keeps the 8 places taken.

**The log** has an `enroll` line per sign-in and per change: the outcome, a
code, the person's id and, for an admin's, the admin's. Never a cookie, a
code, a token, a key, a name, an identity, a Sync ID or a URL.

## Alternatives

- **The MCP client's bearer token for the page.** A browser has none, and it
  would have to be kept where a script can read it.
- **Sessions in the database.** They would survive a restart, which nobody
  needs of an hour, and be in backups.
- **Our own code for the flow.** About 150 lines that a library has had
  certified. The mode's own discovery (0016) stays as it is.
- **`openid-client`.** The same author's, over `oauth4webapi`: more than is
  used here.
- **A page in the browser with an API behind it.** It needs scripts, and a
  build. Five forms don't.
- **A proxy that signs people in and passes a header.** It would have the
  server believe a header; a mistake in the proxy would make anyone anyone.

## Consequences

- A restart signs everyone out of the page; no MCP client notices.
- Signing out here doesn't sign out at the provider. On a shared computer the
  next person may get in without a password. The page says so.
- The public address must be HTTPS, or this machine for trying it: browsers
  make an exception to `Secure` for localhost, though not all of them.
- The page is reachable by whoever reaches the server. A deployment that
  wants less can refuse `/enroll` at its proxy for some networks.
