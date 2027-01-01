# 0016. The `oidc` mode verifies a provider's JWTs, and maps one claim to one person

Date: 2026-12-22
Status: accepted
"A resource server only" superseded by
[0054](0054-the-server-gives-apps-its-own-tokens.md), for a mode of its
own: the `oidc` mode stays as it is here.

Builds on [0012](0012-stateless-http-on-node-http.md), which left the
mode its place, and stands beside
[0011](0011-tokens-as-hashes-in-a-file.md), the `tokens` mode.

## Context

ChatGPT, and Claude on a Team or Enterprise plan, need each person to
sign in with OAuth. The MCP authorization specification was read in both
revisions clients use, 2026-07-28 and 2025-11-25 (Authorization, and in
the newer one Authorization Server Discovery and Security
Considerations). For a server it asks the same in both: be an OAuth 2.1
*resource server*; publish the protected-resource metadata (RFC 9728);
answer a missing or invalid token with a 401; accept only tokens issued
for it. Who signs people in is the *authorization server*, which may be
someone else's.

What providers do differs where it matters here. Two were run in
containers and their tokens looked at (Dex 2.46.1, Keycloak 26.8.4):

- **The audience.** The specification has clients name this server in the
  `resource` parameter (RFC 8707). Dex ignored it, and put the client's id
  in `aud`; Keycloak put there what its client was configured to.
- **The subject.** Keycloak's `sub` is the person's id. Dex's is an
  encoding of the person's id and of the connector they came through.
- **The type.** Neither says `at+jwt` (RFC 9068) in the header: one says
  `JWT`, the other nothing.

## Decision

- **A resource server only.** It verifies access tokens, and has no login
  page, no client registration, no token of its own, and no proxy for a
  provider's endpoints.
- **JWT access tokens, one issuer.** The provider is one URL,
  `ACTUAL_OIDC_ISSUER`; its keys are found by OpenID Connect Discovery,
  whose document must name exactly that issuer.
- **A fixed list of algorithms,** all with a private key only the provider
  has: RSA, ECDSA and Ed25519. Never `none` or an HMAC. It isn't a
  setting: a longer list is a change here.
- **The audience is this server's address unless configured,** and is
  always checked. `ACTUAL_OIDC_AUDIENCE` replaces it, for a provider that
  puts a client's id there; several are allowed, one client each.
- **`exp` is required; `nbf` and `iat` are checked when there,** with 30
  seconds for the clocks.
- **A token that calls itself something else** than an access token or a
  plain JWT is refused (RFC 8725, 3.11).
- **One claim says who it is:** `sub`, or the one `ACTUAL_OIDC_CLAIM`
  names, by its name or by a JSON Pointer (RFC 6901) for one inside
  another. Each person's entry in the principals file has the value, as
  `oidcIdentity`, compared exactly. No provider's format is decoded. The
  value isn't a secret, so it can be in that file.
- **A list matches by any of its values,** so a group can be a person here
  too. Whoever matches two people is refused. `sub` and `email`, one
  person's by definition, are never taken as lists.
- **That is the one exception to "each person's Actual credential is used
  only for that person's requests".** An entry matched by a group is one
  principal with one credential, whoever of the group asks. It takes a
  deployment that names a group as its claim and gives the group's name to
  an entry; no other claim does it. Then whoever manages the group at the
  provider decides who reads that budget, and the log can't tell its members
  apart. People of different entries are kept apart as ever.
- **`email` counts only with `email_verified: true`** next to it. Without it, someone
  could sign up at an open provider with another person's address and
  read their budget.
- **Not served is a 403 without a challenge;** signing in again wouldn't
  change it. A provider that can't be read is a 503: the token may be
  fine.
- **The keys are kept for 10 minutes at most,** read again when a token
  names one we don't have, but at most every 30 seconds, and 5 seconds
  after a failure. Nobody who sends made-up tokens can have us ask the
  provider more than that.
- **The documents are read up to 1 MiB each,** and for 5 seconds. The
  process that reads them is everyone's.
- **A key we don't have, too soon to look again, is a 503.** It may be new,
  and a 401 would have the client throw away a good token. Once a reading
  hasn't brought it, it is a 401, each time, so that the holder of a token
  whose key was withdrawn is told to sign in again. Any reading settles
  every key asked for before it: otherwise whoever sends made-up ones would
  take each reading for themselves. The last 1000 are remembered; more than
  that, all different, between two requests of a client can still leave it
  with a 503. That is an outage for it, never a pass.
- **The server starts without the provider,** which may come up later;
  every request is refused until it does. It tries to read the keys once as
  it starts, and logs a warning that names the setting if it can't. It
  doesn't stop, even when what answers is another issuer's: that too may be
  the provider half started, and a restart of both mustn't depend on which
  is first.
- **An ID token is refused when it has a `c_hash`,** which no access token
  has. OpenID Connect Core 1.0 asks for one only in the hybrid flow
  (3.3.2.11), so a provider may leave it out: this refuses some ID tokens,
  not all. That matters only where a client's ID is the audience: otherwise
  no ID token is for this server.
- **Scopes are asked for, not checked.** The challenge and the metadata
  carry `ACTUAL_OIDC_SCOPES` (`openid` by default), since a provider may
  need one to give the claim. Every tool only reads, so there is nothing
  yet for a scope to separate, and Dex's tokens don't list theirs.
- **`jose` (6.3.1) verifies the signature and the claims.** It has no
  dependencies. The discovery and the keeping of keys are ours: its own
  has no discovery, and reads the clock and the network itself.

## Alternatives

- **Being the authorization server,** or a proxy in front of one that adds
  registration for clients that need it. Far more to get right, with a
  store of clients and codes, and the specification lets it be another
  program.
- **Refusing every ID token,** by `at_hash` or `nonce`, or only taking
  `at+jwt` as RFC 9068 asks. Dex's access token is an ID token made over a
  random value (2.46.1, server/tokens/issuer.go, `SignAccessToken`), with
  both claims and no type: each of these would refuse all of its access
  tokens. As a setting it would be for those who had read why, and they are
  better served by an audience that isn't a client's.
- **Token introspection (RFC 7662).** It covers opaque tokens, at a request
  to the provider for each of ours and a credential to make it. The plan
  has it as a later mode.
- **Reading a known broker's `sub`.** A special case per product, broken
  by its next release. The value as it is, or another claim, needs none.
- **The person's `id` here as the claim's value.** Then a provider's
  usernames would be this server's ids, and whoever can choose a username
  there could choose a person here.
- **The SDK's `requireBearerAuth`.** It leaves the verifying to the caller,
  and 0011 says what it does with two `Authorization` values.

## Consequences

- A token works until it expires: signing out, or removing someone at the
  provider, doesn't stop one already given. Its life is the provider's
  setting, and the docs say to keep it short. Taking someone off the
  principals file needs a restart, as before.
- An audience that other services share lets their tokens in. With a
  client's id as the audience, that client must be used for nothing else,
  and an ID token without a `c_hash` (from a refresh in Dex, perhaps any in
  another provider) is as good as an access token. ID tokens can travel in
  URLs (`id_token_hint`).
- `/federated_claims/user_id`, and the like, are only unique within where
  the person came from. With several sources behind one provider, `sub` is
  the safe one. The docs say so; the server can't tell.
- A provider away for more than 10 minutes stops everyone.
- Scopes as permissions would come with tools that write.
