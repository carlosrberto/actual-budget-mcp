# v1: a multi-person, read-only Actual MCP server

Status: in progress; phase 0 built, in review
Updated: 2026-12-21

## Why another Actual MCP

Several MCP servers for Actual Budget exist. They take one of two
shapes:

- **One Actual login per deployment.** Everyone who reaches the server
  reads the same person's budgets. Serving a second person means a
  second deployment.
- **One master login, separation in code.** The server logs in to
  Actual as an owner who can open every budget, and decides per request
  which budgets a caller may see. A bug in that decision shows one
  person another's budget.

This server takes a third shape: **each person has their own Actual
credential, used only by a process of their own**, and the server
decides only *who is calling*. A bug in that decision refuses someone;
it can't hand them another person's credential, because no process
holds two.

## Scope of v1

**Clients:** Claude (claude.ai, the desktop and phone apps, which use
the same remote connectors), Claude Code, and ChatGPT. Others should
work if they speak standard MCP over stdio or Streamable HTTP, but
aren't tested in v1.

**Transports:** stdio (a local process, one person) and Streamable HTTP
(a remote server, several people).

**Auth modes**, each a module behind one interface that turns a request
into a *principal* (a person) or a refusal:

| mode | v1 | for |
| --- | --- | --- |
| `stdio` | yes | one person, local; no network, no login |
| `oidc` | yes | an OAuth 2.1 resource server: verifies JWT access tokens from any standard OIDC provider (discovery and JWKS), serves the protected-resource metadata (RFC 9728) and the `401` challenge clients start from |
| `tokens` | yes | one bearer token per person, from configuration: for a deployment behind a gateway that already authenticated the person and forwards a per-person token |
| token store + CLI | next | tokens issued, listed and revoked with a CLI, kept hashed in SQLite, per device, with expiry and last use |
| `trusted-header` | later | behind a login proxy that sets a user header, from listed addresses only |
| introspection | later | providers whose access tokens are not JWTs (RFC 7662) |
| web admin | later | after the CLI, with its own login |

**Tools:** read-only, a small set first: accounts and balances, finding
transactions, a month's budget, categories, payees, schedules. Write
tools are out of v1.

## How it fits together

```
client ── stdio or HTTP ──▶ transport
                              │
                        auth module ──▶ principal, or refused
                              │
                         principal map ──▶ credential, budgets, or refused
                              │
                    the principal's worker process
                      (Actual adapter, its own credential)
                              │
                            tools
```

- **Transport** knows MCP, nothing about people.
- **Auth** knows how to recognise a person, nothing about Actual.
- **The principal map** (configuration in v1) says, per person, which
  Actual credential and which budgets. A principal not in it is refused.
- **A worker per principal**, started on first use, holds that person's
  credential and their open budget. Actual's JS API keeps one open
  budget per process (global state), so per-process isolation is both
  the safe design and the one the library forces.
- **The Actual adapter** is the only code that touches Actual's API, so
  a change in a new Actual release lands in one place.
- **Tools** call the adapter and know nothing about auth.

## What is known about the clients

Checked on 2026-12-21; re-check before relying on any of it.

- **claude.ai and the Claude apps** reach a remote server from
  Anthropic's servers, not the person's device, through a custom
  connector. OAuth works with a pre-registered client: the connector's
  advanced settings take a client ID and secret.
- **Claude Code** runs servers over stdio, and reaches remote servers
  over HTTP with its own OAuth sign-in or a fixed header. Unverified:
  whether it can use a pre-registered client ID and secret when the
  provider has no dynamic registration.
- **ChatGPT** reaches remote servers from OpenAI's servers, in its
  developer mode. Its docs list predefined OAuth clients, dynamic client
  registration (RFC 7591) and Client ID Metadata Documents, with PKCE.
  It does not accept a fixed token header as connector auth.
- **Dynamic registration is a property of the provider**, not of this
  server. Some providers have it (Keycloak, Zitadel, Auth0), some don't
  (Dex; Authelia lists it as planned). v1 must work with a pre-
  registered client, and the docs say which clients need more.
- Whatever the client, what a tool returns goes to that client's model
  provider. stdio changes where the server runs, not where answers go.
  The README must say so.

## What makes the numbers right

Correct answers are most of the work, and the tests pin them down:
amounts are integer cents; split transactions; hidden and closed
accounts; transfers; a month's "to budget", carried-over balances and
money held for next month. Each tool's answer is checked against a
seeded budget whose right answers are known.

## Testing

- **End to end, against a real Actual server** in a container, seeded
  with two people, each with their own budget and credential:
  - each person sees their own budget, and only theirs;
  - a token or principal that matches no one, or two, is refused before
    any worker is touched;
  - an expired, forged, wrong-issuer or wrong-audience token is refused
    (`oidc`);
  - the tools' numbers match the seeded budget.
- **The same suite on every Actual release** (the server image and the
  JS API move together), before upgrading.
- **Mutation checks** on the refusals: removing a check must fail a
  test.

## Order of work

The stack is [decision 0001](../decisions/0001-typescript-on-node.md).
Each phase is a GitHub issue; this section is what it builds and when
it is done.

### Phase 0: foundations

`package.json` (pnpm), strict TypeScript (ESM), Biome, Vitest; `src/`
laid out by the layers above (`transport/`, `auth/`, `principals/`,
`actual/`, `tools/`); one CI job running lint, typecheck and tests. No
behaviour yet.

Done: an empty test passes locally and in CI; lint and typecheck are
clean.

### Phase 1: the Actual adapter and the end-to-end harness

`actual/` wraps `@actual-app/api` behind a small interface: open a
budget with a credential, run a read, close. The harness starts
`actualbudget/actual-server` with Testcontainers and seeds a budget
with invented data whose right answers are known: several accounts
(one hidden or closed), transactions, a split, a transfer. The Actual
server image and `@actual-app/api` are pinned to matching versions.

Done: an end-to-end test opens the seeded budget through the adapter
and reads it back correctly; it runs in CI.

### Phase 2: the first tool, over stdio

`list_accounts`: each account with its balance, hidden and closed
accounts handled as Actual shows them, amounts converted from integer
cents. The MCP server over stdio; tests drive it with the SDK's own
client: `tools/list`, then `tools/call`, numbers checked against the
seed.

Done: the end-to-end test passes through real MCP.

### Phase 3: first real use

Configured by environment variables (server URL, credential, budget),
never logged. A README section on running it from Claude Code over
stdio, and the privacy note: what a tool returns goes to the client's
model provider.

Done: someone asks Claude Code for their account balances from their
own Actual and gets the right answer. **This is the first usable
tool.**

In stdio mode there is one person, so phases 1 to 3 run the adapter in
the same process. It sits behind an interface so that phase 4 swaps in
a worker per person without touching the tools.

### After the first tool

4. **A worker per person** and the principal map, with the isolation
   tests.
5. **HTTP and `tokens`.**
6. **`oidc`**, tested against at least two different providers; then
   claude.ai, Claude Code and ChatGPT connected for real.
7. **The rest of the v1 tools**, each with its numbers checked.
8. **Docs:** per auth mode, per client, and the mistakes each invites.

## Open questions

- The name, the license, and when the repo becomes public.
- How a person's Actual credential is provided: an API key made while
  signed in as that person, or a password; and how it is rotated.

## Done means

The three clients in scope connect and answer from the right budget for
two different people on one deployment, and the end-to-end suite proves
that neither can reach the other's budget, in every auth mode v1 ships.
