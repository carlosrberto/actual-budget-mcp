# Sign-in with the provider's tokens

Reference for `ACTUAL_AUTH_MODE=oidc`. Users sign in with their browser at a
**sign-in provider** of your choice, with OAuth 2.1 and OpenID Connect (OIDC). **The
provider gives their AI app its tokens:** short-lived ones, which the app sends with
every request. The server checks the token and looks up the user. It never sees
their password, and there are no [access tokens](tokens.md) to create or hand out.

**For a new server, use the [`oauth` mode](oauth.md) instead,** which [the
guide](../setup/sign-in.md) sets up. Users sign in at the same provider, and this
server makes the apps' tokens: you register no app, and the provider has less to
do. [How the two differ](oauth.md).

**Use this one when:**

- the provider has to be able to end an app's access by itself, as when someone
  leaves it;
- a group shares one budget, with [the claim `groups`](#identifying-users);
- you want no [enrollment page](../enrolling.md), and so no database.

**To set it up,** follow [the guide](../setup/sign-in.md) up to its step 8, then, in
`compose.yaml`:

1. Set `ACTUAL_AUTH_MODE: oidc`, take out `ACTUAL_OAUTH_SIGNING_KEY_FILE`, and add
   `ACTUAL_OIDC_SCOPES: openid offline_access`.
2. [Register each app](#register-each-app) at the provider.
3. [Give your users the client IDs](../enrolling.md#5-add-the-connection-details),
   and run `docker compose up -d`.

## Provider requirements

Any OpenID Connect (OIDC) provider works if it:

- **gives JWT access tokens,** signed with RSA, ECDSA or Ed25519. Opaque
  tokens, readable only by the provider, are refused (`malformed-token`);
- **publishes its discovery document** at
  `<issuer>/.well-known/openid-configuration`, over HTTPS, with `S256` in
  `code_challenge_methods_supported`: AI apps refuse to go on without it;
- **can set an `aud` unique to this server:** see [the
  audience](#the-audience);
- **is reachable** from this server, the user's browser and the app. claude.ai
  and ChatGPT connect from their own servers, so they need it on the public
  internet;
- **knows the app:** you register it as a *client* or, if the provider supports
  Client ID Metadata Documents or dynamic registration, it does so by itself.

If yours can't, use the [`oauth` mode](oauth.md), where the provider only signs
users in, or put [a proxy](#using-an-oauth-proxy-instead) in front.

## Using an OAuth proxy instead

If your provider doesn't meet the requirements, put an *OAuth proxy* in front
of a server with [access tokens](tokens.md). The proxy signs users in and adds
their token to each request. This project doesn't include or test one. The
proxy must:

- sign each user in, and speak the OAuth that the AI app expects;
- **send each user's own token** to this server, as the request's one
  `Authorization: Bearer abm_…` header, in place of the one the app sent;
- refuse users without a token;
- pass on a `Host` that this server allows (`ACTUAL_HTTP_ALLOWED_HOSTS`), and
  drop the app's `Origin` ([why](../troubleshooting.md#the-origin-check));
- forward responses without buffering them.

> [!WARNING]
> **Never use one token for everyone:** all users would see the same budget.
> The proxy holds every user's token, so protect it as carefully as the
> server.

## The settings

| setting | an example | what it is |
| --- | --- | --- |
| `ACTUAL_AUTH_MODE` | `oidc` | turns this mode on |
| `ACTUAL_OIDC_ISSUER` | `https://id.example.com/realms/people` | the provider's address, as it writes it in its tokens. It is the `issuer` of its discovery document, including any final slash |
| `ACTUAL_PUBLIC_URL` | `https://mcp.example.com/mcp` | this server's address, as users give it to their app. It has to be exactly that everywhere: an app compares it with what this server says of itself |
| `ACTUAL_HTTP_ALLOWED_HOSTS` | `mcp.example.com` | the name in that address |
| `ACTUAL_OIDC_AUDIENCE` | `the-client-id` | only if the provider can't put this server's address in `aud` |
| `ACTUAL_OIDC_CLAIM` | `sub`, the default | which part of the token says who the user is |
| `ACTUAL_OIDC_SCOPES` | `openid offline_access` | what the app is told to ask the provider for; `openid` by default |

For example, if your provider can only put the client's ID in `aud`, and gives
the user's id inside another claim, for which it needs a scope of its own:

```sh
ACTUAL_OIDC_AUDIENCE=the-client-id
ACTUAL_OIDC_CLAIM=/account/id
ACTUAL_OIDC_SCOPES="openid account"
```

They go in `compose.yaml`, under `environment`. The users come from [the
enrollment page](../enrolling.md) or the [principals file](../principals.md),
and there are no tokens to make.

## Register each app

In the provider, make a client for each kind of app, with the
authorization code flow, PKCE, and the app's redirect address:

| app | redirect address |
| --- | --- |
| [Claude Code](../clients/claude-code.md#with-sign-in) | `http://localhost:3118/callback`, with a port you choose |
| [claude.ai and the Claude apps](../clients/claude.md#signing-in-with-oauth) | `https://claude.ai/api/mcp/auth_callback` |
| [ChatGPT](../clients/chatgpt.md#connect-it) | the one ChatGPT shows as you add the server |

- **Give access tokens a short life:** minutes, not days. One already given
  works until it expires, even after its user signs out or is removed at the
  provider. Look for the setting: some providers give them a day unless told
  otherwise.
- **Let the client have refresh tokens,** so that users don't sign in again
  each time.
- **Check who can sign up.** Anyone who can make an account can get a good
  token. They are still refused here unless you list them, or let them use the
  enrollment page.

For example, this is a client for Claude in Keycloak, in the list `clients` of the
guide's `people-realm.json`. The others are the same, with their own `clientId` and
redirect address:

```json
{
  "clientId": "claude",
  "publicClient": true,
  "standardFlowEnabled": true,
  "directAccessGrantsEnabled": false,
  "redirectUris": ["https://claude.ai/api/mcp/auth_callback"],
  "attributes": { "pkce.code.challenge.method": "S256" },
  "protocolMappers": [
    {
      "name": "for this server",
      "protocol": "openid-connect",
      "protocolMapper": "oidc-audience-mapper",
      "config": {
        "included.custom.audience": "https://mcp.example.com/mcp",
        "access.token.claim": "true",
        "id.token.claim": "false"
      }
    }
  ]
}
```

Keycloak reads that file only the first time it starts. Afterwards, add the client
with its own command, with `kc` from [step 6 of the
guide](../setup/sign-in.md#6-make-your-account) and the client in a file:
`kc create clients -r people -f - < claude-client.json`.

## The audience

A token's audience, `aud`, says which service it is for. **It must be for this
server and nothing else.** If other services share the audience, their
operators can use the tokens they receive to read budgets here.

- **Best is this server's address,** the default here. An app sends it to the
  provider as `resource`, and some providers use that. In others you set it,
  for the client or for one of its scopes: look in their docs for the
  *audience* of an access token.
- **Never one that a provider puts in every token,** whichever client it is
  for.
- **If the provider can only put the client's ID there,** set
  `ACTUAL_OIDC_AUDIENCE` to that ID, and make that client for this server
  alone.

> [!WARNING]
> With a client's ID as the audience, that client's **ID tokens can open a
> budget too**. So prefer a provider that can put this server's address in
> `aud`: then no ID token is for this server. If yours can't, use that client
> for nothing else, and make its tokens short-lived.

An ID token says who signed in, and apps handle it with less care than an
access token. An app may send an old one back to the provider in the address
of its sign-in page (`id_token_hint`, which [ChatGPT may
do](https://developers.openai.com/plugins/build/auth.md)), and addresses end
up in browser histories and logs.

This server refuses an ID token only when it has a `c_hash`. A provider may
leave that out of all of them, or put it in a sign-in's and not in a refresh's.
One without it looks just like an access token.

## Identifying users

A token is a list of *claims*, such as `sub` or `email`. By default the server
identifies users by `sub`, unique to each user of a provider.
`ACTUAL_OIDC_CLAIM` names another claim, if you need one:

| `ACTUAL_OIDC_CLAIM` | when | keep in mind |
| --- | --- | --- |
| `sub` (the default) | nearly always | it may look like noise: some providers that pass users on from another one (brokers) encode where they came from in it. Copy it as it is; this server never decodes it |
| a path, such as `/account/id` | the id you want is inside another claim. A broker may give there the id as it was at the source | that id is unique only within that source. With several behind one provider, two users can have the same one: use `sub` |
| `email` | you know users' addresses and not their ids | it counts only if the token says `email_verified: true` next to it, also when it is inside another claim. An address in a claim of any other name isn't checked so. If an address passes to someone else, so does the budget |
| `groups` | the users of a group share one budget | **everyone in the group is one user here,** with one Actual key, and the log can't say which of them asked. Whoever manages the group at the provider grants the budget: adding someone is enough, with no change here. Any value of the list can match; someone whose groups match two entries is refused |

A name that starts with `/` is a path into the token ([JSON
Pointer](https://www.rfc-editor.org/rfc/rfc6901)). Any other is the name of a
claim, dots and all.

> [!WARNING]
> Don't choose a claim that users can change themselves, such as a username
> or a nickname in many providers. Anyone who takes user A's name can read
> user A's budget.

## Linking users to budgets

Users add their own key on [the enrollment page](../enrolling.md), as in the
guide. Or list each in the [principals file](../principals.md) with that
claim's value as `oidcIdentity`:

```json
{
  "id": "user-a",
  "oidcIdentity": "8f14e45f-ceea-467f-a8d2-1b2c3d4e5f60",
  "serverUrl": "https://actual.example.com",
  "syncId": "the budget's Sync ID",
  "apiKeyFile": "secrets/user-a-actual-key"
}
```

The comparison is exact, including capitals. The value isn't a secret. Users
without an `oidcIdentity` can't sign in. The server doesn't start if two users
share a value, or if nobody has one.

**Where to find it:** in most providers, on the user's page in the
administration, as their ID.

For a provider that encodes it, look inside a token of theirs. They sign in
with a client that shows them the token, and this prints its claims on their
own machine. It asks for the token without showing it:

```sh
{
  printf 'Access token: '; IFS= read -rs token; echo
  token="$token" node -p 'JSON.parse(Buffer.from(process.env.token.split(".")[1], "base64url"))'
  unset token
}
```

> [!WARNING]
> Don't paste a token in a web page that decodes them: until it expires, it
> opens their budget.

This server's log never has the value, only that it matched nobody.

## Reverse proxy

A reverse proxy with TLS goes in front, [as for
`tokens`](tokens.md#reverse-proxy-and-https). It must pass two paths to this
server: `/mcp`, and `/.well-known/oauth-protected-resource/mcp`, which tells
an app where to sign in. To see that it does, this should print the provider's
address:

```sh
curl -s https://mcp.example.com/.well-known/oauth-protected-resource/mcp
```

**If the address has more before `/mcp`,** as in
`https://example.com/budget/mcp`, the proxy treats the two paths differently.
This server answers MCP only at `/mcp`, and the metadata where the address
says:

| a request for | goes to this server as |
| --- | --- |
| `/budget/mcp` | `/mcp`: without the prefix |
| `/.well-known/oauth-protected-resource/budget/mcp` | the same, unchanged |

## How a connection works

```mermaid
sequenceDiagram
    actor U as user A
    participant C as user A's AI app
    participant S as this server
    participant P as the sign-in provider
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
    Note over S: Is its claim exactly one user's<br/>oidcIdentity? If not: 403
    S-->>C: user A's answer, as in the tokens mode
```

- **The token is checked here,** with the provider's public keys. The
  provider isn't asked about each request: the keys are kept for up to 10
  minutes, and read again when a token names one that isn't among them
  (every 30 seconds at most). A key first asked for in between may be new,
  so the answer to its token is a `503` until the next look, and a `401`
  after it if the key still isn't there.
- **Then it is taken off the request.** No tool and no worker sees it, and
  it is never sent to Actual, which gets that user's own
  [API key](../actual-key.md).
- **What follows** is what follows in
  [`tokens`](tokens.md#how-a-request-is-handled): their queue, their
  worker, their budget.
- **If the provider is down,** users go on until the keys are 10 minutes
  old, or their token expires. Then everyone gets a `503` until it is
  back. The server starts without it, and says so: as it starts it tries
  to read the keys, and logs a warning (`"event":"start"`, with one of the
  `provider-` codes below) if it can't. A mistyped issuer shows there.

Why it is built this way:
[decision 0016](../decisions/0016-oidc-a-resource-server.md).

## Refused requests

The server's log has a line for each request it refused: `"event":"request"`
and a `code`. [Troubleshooting](../troubleshooting.md#with-oidc) says what
each means.

## Common mistakes

- **An audience shared with other services.** [The audience](#the-audience) is
  what keeps another service's tokens out.
- **A claim users can edit,** or an id that is unique only within one of
  several sources: see [identifying users](#identifying-users).
- **An address that isn't the one users type.** With
  `https://mcp.example.com/mcp` configured and `https://www.example.com/mcp`
  typed, the app refuses to sign in.
- **Long-lived access tokens.** This server can't cancel one.
- **Leaving out the metadata's path** in the reverse proxy, or putting a
  login of the proxy's own in front of it: AI apps can't fill that in.
- **Plain HTTP.** Every address must be `https://`, except on this machine, for
  testing.

## Removing a user

[Remove someone](../inviting.md#remove-someone-with-sign-in) has each command,
with the guide's Keycloak. In this order:

1. **[Remove them](../enrolling.md#users) on the enrollment page,** with
   no restart. If they are in the principals file instead, take them off it,
   delete their key's file, and **restart the server.**
   From then on they are refused, whatever token they have.
2. **Remove them at the provider,** or from what it lets them use. Alone it
   isn't enough: a token they already have works until it expires.
3. **They [revoke the key in Actual](../actual-key.md#keeping-the-key-safe),**
   because your server had it.
