# `oidc`: several people, each signing in

One server for everyone, over HTTP. Each person signs in, in their
browser, at an **OAuth provider that you choose and run or rent**; their
client gets an access token from it and sends that with every request.
This server checks the token and looks up whose it is. It keeps no password
of theirs, and has no login page of its own.

**Use it when** a client can only sign in with OAuth
([ChatGPT](../clients/chatgpt.md), or
[Claude on a Team or Enterprise plan](../clients/claude.md)), or when your
people already have accounts at a provider. If neither is so,
[`tokens`](tokens.md) is less to run.

> **What was tried:** the whole sign-in, with the MCP SDK's own client
> against [Dex](https://dexidp.io) 2.46.1 and
> [Keycloak](https://www.keycloak.org) 26.8.4, in this project's tests.
> **Not tried yet:** claude.ai, Claude Code and ChatGPT signing in this
> way; what is said of them comes from their docs, read on 2026-12-22.

## What the provider has to do

Any OpenID Connect provider will do if it:

- **gives JWT access tokens,** signed with RSA, ECDSA or Ed25519. An
  opaque token, which only the provider can read, is refused
  (`malformed-token`);
- publishes its discovery document at
  `<issuer>/.well-known/openid-configuration`, over HTTPS, with
  `S256` in `code_challenge_methods_supported`: MCP clients refuse to go
  on without it;
- **can put something in the token's `aud` that is for this server
  only** (step 2);
- is reachable by this server, by the browser of whoever signs in, and
  by the client: claude.ai and ChatGPT ask it from their own servers, so
  for them it has to be on the public internet;
- knows the client: by a client you register in it, or by itself, if it
  supports Client ID Metadata Documents or dynamic registration. Each
  client's page says what to register.

## Set it up

You need [the server built](../../README.md#building-it-from-the-source),
or [its container](../../README.md#running-it-as-a-container).

**1. Choose the server's address,** the one people will give their
client, such as `https://mcp.example.com/mcp`. It has to be exactly that
everywhere: a client compares it with what this server says of itself.

**2. Register the client in the provider,** with the authorization code
flow, PKCE, and the redirect address on the client's page
([Claude](../clients/claude.md#signing-in-with-oauth),
[Claude Code](../clients/claude-code.md#over-http-signing-in),
[ChatGPT](../clients/chatgpt.md#connect-it)). Then see to these:

- **The audience.** The token's `aud` must say that it is for this server.
  Best is the server's address, which is the default here: a client sends
  it to the provider as `resource`, and some providers use that; in others
  you set it for the client (in Keycloak, a mapper of type *Audience* with
  the address as *Included Custom Audience*). A provider that can only put
  the client's ID there, as Dex does, needs `ACTUAL_OIDC_AUDIENCE` set to
  that ID.
- **Whatever it is, it must be for this server and nothing else.** If
  other services get tokens with the same audience, whoever runs one of
  them can use the tokens it receives to read budgets here. So don't use
  one that a provider puts in every token (such as Keycloak's `account`),
  and make a client for this server alone if its ID is the audience.
- **With a client's ID as the audience, that client's ID tokens can open a
  budget too.** An ID token tells the client who signed in, and is for the
  client's ID; if that is this server's audience, it is for this server as
  well. ID tokens are handled with less care: a client may send an old one
  back to the provider in the address of its sign-in page
  (`id_token_hint`, which
  [ChatGPT may do](https://developers.openai.com/plugins/build/auth.md)),
  and addresses end up in browser histories and logs. This server refuses
  an ID token when it can tell, which is only when it has a `c_hash`. Dex
  puts one in the ID token of a sign-in, but not of a refresh, which then
  looks just like an access token. Other providers may put it in none: with
  the usual sign-in (the authorization code flow) it is optional. So
  **prefer a provider that can put this server's address in `aud`**: then
  no ID token is for this server. If yours can't, use that client for
  nothing else, and make its tokens short-lived.
- **A short life for access tokens:** minutes, not days. One already given
  works until it expires, even after its person signs out or is removed at
  the provider. Dex's last 24 hours unless its `expiry.idTokens` says
  otherwise. Let the client have refresh tokens, so that people don't sign
  in again each time.
- **Who can sign up.** Anyone who can make an account can get a good
  token; they are still refused here unless you list them.

**3. Choose what says who a person is.** By default it is the token's
`sub`, which a provider never gives to two people. `ACTUAL_OIDC_CLAIM`
names another claim, if you must:

| `ACTUAL_OIDC_CLAIM` | when | mind that |
| --- | --- | --- |
| `sub` (the default) | nearly always | it may look like noise: some providers that pass people on from another one (brokers) encode where they came from in it. Copy it as it is; this server never decodes it |
| `/federated_claims/user_id` | a broker that also gives the id as it was at the source; Dex does, with the scope `federated:id` | it is unique only within that source. With several behind one provider, two people can have the same one: use `sub` |
| `email` | you know people's addresses and not their ids | it counts only if the token says `email_verified: true` next to it, also when it is inside another claim. An address in a claim of any other name isn't checked so. If an address passes to someone else, so does the budget |
| `groups` | the people of a group share one budget | **everyone in the group is one person here,** with one Actual key, and the log can't say which of them asked. Whoever manages the group at the provider grants the budget: adding someone is enough, with no change here. Any value of the list can match; someone whose groups match two entries is refused |

A name that starts with `/` is a path into the token
([JSON Pointer](https://www.rfc-editor.org/rfc/rfc6901)); any other is the
name of a claim, dots and all. Don't choose one that people can change
themselves, such as a username or a nickname in many providers: whoever
takes user A's name reads user A's budget.

**4. List the people,** or [let them enroll themselves](../enrolling.md) on a
page of the server's. To list them, put each in the
[principals file](../../README.md#several-people-a-principals-file), as for
any mode, with that claim's value as `oidcIdentity`:

```json
{
  "id": "user-a",
  "oidcIdentity": "8f14e45f-ceea-467f-a8d2-1b2c3d4e5f60",
  "serverUrl": "https://actual.example.com",
  "syncId": "the budget's Sync ID",
  "apiKeyFile": "secrets/user-a-actual-key"
}
```

It is compared exactly, capitals included. It isn't a secret. Someone
without one can't sign in; the same one twice, or nobody with one, and the
server doesn't start.

**Where to find it:** on the person's page in the provider's
administration, for most (in Keycloak, the user's **ID**). For one that
encodes it, look inside a token of theirs: they sign in with a client
that shows them the token, and this prints its claims on their own
machine, asking for it without showing it:

```sh
printf 'Access token: '; IFS= read -rs token; echo
token="$token" node -p 'JSON.parse(Buffer.from(process.env.token.split(".")[1], "base64url"))'
unset token
```

Don't paste a token in a web page that decodes them: until it expires, it
opens their budget. This server's log never has the value, only that it
matched nobody.

**5. Start it:**

```sh
export ACTUAL_PRINCIPALS_FILE="$HOME/actual-budget-mcp-files/principals.json"
export ACTUAL_HTTP_PORT=8080
export ACTUAL_HTTP_ALLOWED_HOSTS=mcp.example.com
export ACTUAL_AUTH_MODE=oidc
export ACTUAL_OIDC_ISSUER=https://id.example.com
export ACTUAL_OIDC_PUBLIC_URL=https://mcp.example.com/mcp
"$(node -p process.execPath)" dist/index.js
```

The issuer is the `issuer` of the provider's discovery document, to the
last slash. Add `ACTUAL_OIDC_AUDIENCE`, `ACTUAL_OIDC_CLAIM` and
`ACTUAL_OIDC_SCOPES` (what the client is told to ask for, `openid` by
default) if steps 2 and 3 need them. For a provider like Dex, all three:

```sh
export ACTUAL_OIDC_AUDIENCE=the-client-id
export ACTUAL_OIDC_CLAIM=/federated_claims/user_id
export ACTUAL_OIDC_SCOPES="openid federated:id"
```

In the container, set the same variables under `environment`, but for the
principals file, the port and the address, which the image sets. There
are no tokens to make: skip that step, and `/data`.

**6. Put a reverse proxy with TLS in front,**
[as for `tokens`](tokens.md#set-it-up) (its step 5). It must pass two paths
to this server: `/mcp` and
`/.well-known/oauth-protected-resource/mcp`, which tells a client where to
sign in. To see that it does, this should print the provider's address:

```sh
curl -s https://mcp.example.com/.well-known/oauth-protected-resource/mcp
```

**If the address has more before `/mcp`,** as in
`https://example.com/budget/mcp`, the proxy treats the two paths
differently, because this server answers MCP only at `/mcp`, and the
metadata where the address says:

| a request for | goes to this server as |
| --- | --- |
| `/budget/mcp` | `/mcp`: without the prefix |
| `/.well-known/oauth-protected-resource/budget/mcp` | the same, unchanged |

**7. Each person connects their client,** with the server's address, and
signs in as themselves.

## What happens when someone connects

```mermaid
sequenceDiagram
    actor U as user A
    participant C as user A's client
    participant S as this server
    participant P as the OAuth provider
    C->>S: POST /mcp, with no token
    S-->>C: 401, and where the metadata is
    C->>S: GET /.well-known/oauth-protected-resource/mcp
    S-->>C: this server's address, and the provider's
    C->>P: discovery: where to sign in
    P-->>C: its endpoints
    C->>U: opens the provider's page
    U->>P: signs in
    P-->>C: a code, through the browser
    C->>P: the code, and the PKCE proof
    P-->>C: an access token for this server
    C->>S: POST /mcp, with the token
    opt no keys yet, or too old, or the token names a new one
        S->>P: discovery, then its public keys
        P-->>S: the keys
        Note over S: If they can't be had: 503
    end
    Note over S: Is it signed by the provider, from this issuer,<br/>for this server, and within its time? If not: 401
    Note over S: Is its claim exactly one person's<br/>oidcIdentity? If not: 403
    S-->>C: user A's answer, as in the tokens mode
```

- **The token is checked here,** with the provider's public keys. The
  provider isn't asked about each request: the keys are kept for up to 10
  minutes, and read again when a token names one that isn't among them
  (every 30 seconds at most). A key first asked for in between may be new,
  so the answer to its token is a `503` until the next look, and a `401`
  after it if the key still isn't there.
- **Then it is taken off the request.** No tool and no worker sees it, and
  it is never sent to Actual, which gets that person's own
  [API key](../actual-key.md).
- **What follows** is what follows in
  [`tokens`](tokens.md#what-happens-to-one-question): their queue, their
  worker, their budget.
- **If the provider is down,** people go on until the keys are 10 minutes
  old, or their token expires. Then everyone gets a `503` until it is
  back. The server starts without it, and says so: as it starts it tries
  to read the keys, and logs a warning (`"event":"start"`, with one of the
  `provider-` codes below) if it can't. A mistyped issuer shows there.

Why it is built this way:
[decision 0016](../decisions/0016-oidc-a-resource-server.md).

## When it refuses

The server's log has a line for each request it refused:
`"event":"request"` and a `code`.

| status | `code` | what it means |
| --- | --- | --- |
| 401 | `no-token` | the client hasn't signed in yet. One of these starts every sign-in; if nothing follows, the client couldn't read the metadata or the provider's discovery, or isn't registered there |
| 401 | `wrong-audience` | the token isn't for this server: see step 2, and compare its `aud` with `ACTUAL_OIDC_AUDIENCE`, or with the address |
| 401 | `wrong-issuer` | `ACTUAL_OIDC_ISSUER` isn't what the provider writes in `iss`, or the token is from another one |
| 401 | `malformed-token` | not a JWT, or one without `exp`: an opaque token, or one of the `tokens` mode |
| 401 | `expired-token` | normal: the client gets another. If it always says so, a clock is wrong |
| 401 | `token-not-valid-yet` | the provider's clock is over 30 seconds ahead of this one's |
| 401 | `algorithm-not-allowed` | signed with a shared secret (`HS256`) or not at all: choose RS256 or ES256 in the provider |
| 401 | `wrong-token-type` | a JWT of another kind, by its own header |
| 401 | `id-token` | the client sent its ID token instead of the access token |
| 401 | `unknown-key`, `bad-signature` | not signed with a key the provider publishes |
| 403 | `unknown-identity` | a good token of someone who isn't listed: check `oidcIdentity`, and restart after changing it. With [the page](../enrolling.md), they haven't enrolled, or the provider gives the page another `sub` for them |
| 403 | `person-disabled` | they enrolled, and an admin stopped them |
| 403 | `server-changed` | they enrolled when the server used another Actual: they must paste a key again |
| 403 | `claim-missing` | the token has no such claim, or it isn't text: check `ACTUAL_OIDC_CLAIM`, and whether the provider needs a scope to give it (`ACTUAL_OIDC_SCOPES`) |
| 403 | `email-not-verified` | the claim is `email`, and the token doesn't say it is verified |
| 403 | `ambiguous-identity` | the claim's list matches two people, or one person is in the principals file and has enrolled too |
| 503 | `provider-unreachable` | the provider didn't answer this server, or not with a `200` within a few seconds |
| 503 | `enrollment-unreadable` | the database of those who enrolled can't be read, and the file doesn't have this person: check its folder, and the disk |
| 503 | `key-not-known-yet` | the token names a key this server doesn't have and hasn't looked for yet: normal for up to 30 seconds after the provider changes its keys. If the provider has no such key, it becomes a 401 `unknown-key` at the next look |
| 503 | `provider-misconfigured` | its discovery document names another issuer, has no key set over HTTPS, or is over 1 MiB: compare `ACTUAL_OIDC_ISSUER` with the document's `issuer` |

`host-not-allowed` and `origin-not-allowed` are as
[in the other mode](../clients/claude.md#when-it-doesnt-connect).

## Mistakes it invites

- **An audience shared with other services,** or no thought given to it.
  See step 2: it is what keeps another service's tokens out.
- **A claim people can edit,** or an id that is unique only within one of
  several sources. See step 3.
- **Another address than people type.** With `https://mcp.example.com/mcp`
  configured and `https://www.example.com/mcp` typed, the client refuses to
  sign in.
- **Long-lived access tokens.** This server can't cancel one.
- **Leaving out the metadata's path** in the reverse proxy, or putting a
  login of the proxy's own in front of it: clients can't fill that in.
- **Plain HTTP.** Every address must be `https://`, but for one on this
  machine, to try it.

## When someone leaves

1. **Take them off the principals file,** delete their key's file, and
   **restart the server;** or, if they enrolled themselves,
   [disable or remove them](../enrolling.md#what-an-admin-does) on the page,
   with no restart. From then on they are refused, whatever token they have.
2. **Remove them at the provider,** or from what it lets them use. Alone it
   isn't enough: a token they already have works until it expires.
3. **They [revoke the key in Actual](../actual-key.md#what-to-know-about-the-key),**
   since you have had it.
