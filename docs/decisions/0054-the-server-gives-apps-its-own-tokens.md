# 0054. The server gives apps its own tokens

Date: 2027-01-01
Status: accepted; the design and its twelve choices were confirmed by the user
on 2026-12-31, in issue #61. Supersedes "a resource server only" of
[0016](0016-oidc-a-resource-server.md), for a mode of its own: the `oidc` mode
stays as 0016 has it

## Context

In the `oidc` mode the provider makes the tokens, so it also decides how long an
app stays connected. Where a refresh token ends with the person's browser
session, every app is disconnected each day. The provider has to give JWT access
tokens with an audience for this server alone, which not every one can. And each
app has to be registered there, and its ID copied by hand.

What has to be asked of a provider is only who someone is.

Read for this, at the versions used:

- **The MCP specification, 2026-07-28** (Authorization): a client finds who makes
  the tokens from the protected resource's metadata; PKCE with `S256`; a token
  for one resource (RFC 8707); `iss` in each answer (RFC 9207); client ID
  metadata documents before any registration.
- **oidc-provider 9.16.4.** It checks requests, makes codes and tokens, and
  notices a code or a refresh token used twice. Some of what it does by default
  would disconnect people, which is what the next section is about.

## Decision

**A third mode, `oauth`:** an OAuth 2.1 authorization server, for this server
alone. It takes no token but its own.

```mermaid
sequenceDiagram
    participant A as the AI app
    participant B as the person's browser
    participant S as this server
    participant P as the sign-in provider
    A->>S: /mcp, with no token
    S-->>A: 401, and where its metadata is
    A->>B: open /authorize
    B->>S: /authorize, with the app's ID
    S->>S: read the app's document, check the return address
    B->>P: sign in, if the page has no session
    P-->>B: back to this server
    B->>S: "Allow"
    S-->>B: to the app's own address, with a code
    B->>A: the code
    A->>S: /token, with the code and the PKCE proof
    S-->>A: an access token and a refresh token
    loop each hour
        A->>S: /token, with the refresh token
        S-->>A: new ones: the provider isn't asked
    end
```

**What a token is.**

| | access token | refresh token |
| --- | --- | --- |
| what | a JWT, ES256, for our address alone | 256 random bits or more |
| lasts | an hour, or less by a setting | 60 days from each use, and the connection 180 days at most, by a setting |
| kept here | nowhere | its SHA-256 |
| checked | signature, then whether its connection is there and whose it is, at each request | the same, at each renewal |

So ending a connection works at once, and not when a token is over.

**A connection is bound to a person's id and to who they are at the provider.**
An id in the principals file is a name that may be given to somebody else.

**oidc-provider is behind one module,** pinned exactly, which a lint rule keeps.
What it stores isn't stored as it gives it: its `adapter` is made of our own
tables and memory. Around it:

1. **A replaced refresh token works for 60 seconds.** The library ends the
   connection at the first use of a replaced one, and apps do renew twice at
   once. After the 60 seconds, which no use makes longer, it ends the connection.
2. **What a request to `/token` writes is one transaction, before the answer.**
   The library marks the old token and then saves the new one: a failure between
   the two would leave the app with neither.
3. **Whatever can't be told now is a 503,** and ends nothing. Left alone, it
   would be a 500, or an `invalid_client`, at which Claude Code throws its
   tokens away.
4. **Apps' documents are read and kept by us.** The library can read them, as an
   experiment; it answers `invalid_client` when it can't, and connects before it
   knows whether an address is private. To it, an app is a client like any other.
5. **The metadata is ours.** The library's always lists `openid`, which this
   server isn't a provider of.
6. **The scope and the question are filled in.** There is one scope, and the
   person is always asked.
7. **Its session cookie is taken out.** The page's session is the only one.
8. **Our public address is said by us,** not by the request.

**A request is allowed only in the browser that brought it.** Otherwise someone
could start a request of their own, send the link to another person, and get a
code for that person's budgets when they press "Allow".

**What is in memory, and what isn't.** A request that waits for its person, and a
code that waits for its app, are in memory, as the page's sessions are
([0022](0022-the-pages-sessions-and-requests.md)): a restart in the middle of
connecting means starting again from the app. A connection is in the database from
the moment the app turns in its code, and a restart loses none.

**Each row has a seal:** an HMAC by a key derived (HKDF) from the sealing key of
[0021](0021-keys-at-rest-are-sealed.md), over every column and the table's name;
a token's, over its person too. Nothing in these rows has to be hidden, but
whoever can write to the file must not be able to add a connection to someone's
budget. A new sealing key seals them again at start, as it does the keys.

**An app's document is fetched with care,** since a stranger gives its address:

- only `https`, at a name, with a path and no port of its own;
- every address of the name has to be public, and the connection goes to the
  ones that were checked, so the name can't say another in between;
- no redirect, 5 seconds in all, 32 KB, four at once and thirty a minute;
- a copy is good for an hour, then read again when someone connects, and for a
  week if it can't be. A renewal uses the copy, however old, and reads nothing.

**The signing key is a file,** outside the database's folder, or the server
doesn't start. It has one key: with another, each app renews at its next request,
which needs only the database.

**When access ends.**

| what happens | what ends |
| --- | --- |
| someone disconnects an app | that connection, at once |
| someone is removed or disabled, or leaves | all of theirs, in the same transaction |
| someone is taken out of the principals file | all of theirs, when the server starts |
| someone signs in and is no longer allowed | all of theirs |
| someone leaves the group and doesn't sign in | nothing, until the connection is over |

The last one is the cost of not asking the provider at each renewal. No standard
way to notice it works with every provider.

## What each thing gives

| who has | gets |
| --- | --- |
| the database, or a backup of it | who connected which app, and when. No token |
| the signing key alone | nothing: a token has to name a connection, whose ID is 256 random bits |
| both | access to the budgets of whoever has a connection |
| the sealing key and a way to write to the database | the same, and every Actual key |
| one refresh token | one person's budgets, until the app or the thief uses a replaced one |

## Confirmed

By the user, on 2026-12-31:

| # | choice | instead |
| --- | --- | --- |
| 1 | `oidc-provider`, behind one module, pinned exactly | Better Auth, which does far more, or code of our own |
| 2 | No open registration; an admin adds other apps | A door open to anyone |
| 3 | Any app with a document may ask, with a warning for one not known; a list is a setting | Only a list |
| 4 | 60 days without use end a connection | Longer, for apps left alone |
| 5 | 180 days end any, by a setting | No end |
| 6 | An hour for an access token, and each request checks the connection | A token that works until it is over |
| 7 | 60 seconds for a replaced refresh token | None, which disconnects an app that renews twice at once |
| 8 | No signing key file, no start | Making one beside the database, and so in every backup |
| 9 | People of the principals file may use it, by their provider identity | Only the enrolled |
| 10 | An address of its own for the browser's pages, as a setting | Everything public |
| 11 | The sign-in guide's default, once it was tried with the real apps | Two ways side by side for good |
| 12 | A security review of its own before a release | The usual one alone |

## Alternatives

- **A proxy for the provider's endpoints,** which would keep its tokens and hide
  it: the provider's sessions would still decide, and we would hold its tokens.
- **Opaque access tokens,** looked up by hash. The connection is looked up anyway,
  so they would be as good; a signature also refuses anything made up without
  asking the database.
- **The library's own reading of documents,** which changed three times in 2026.
- **A table for codes and waiting requests.** They live for minutes, and anyone
  can cause one: they would be writes that a stranger makes.

## Consequences

- A mistake here lets someone into a budget. That code was the provider's.
- The mode needs the enrollment page's database, whoever its people are.
- `oidc-provider` brings Koa. None of it is loaded in another mode.
- An update of `oidc-provider` is read before it is taken: the comments in
  `src/connections/` say what each part relies on.
- What would make us revisit it: a provider-independent way to hear that someone
  left a group, or the library's documents out of their experiment.
