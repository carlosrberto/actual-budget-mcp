# v1: a multi-person, read-only Actual MCP server

Status: done. Every phase is built and released (0.1.0 to 0.5.0), and the three clients in scope answer from a real deployment: claude.ai, ChatGPT and Claude Code (2026-12-24). Kept for "The seed budget", which the tests follow, and for the auth modes marked next and later
Updated: 2026-12-24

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
| `tokens` | yes | bearer tokens, each one person's: made, listed and revoked with a CLI, kept as hashes in a tokens file. For clients that send a fixed header (Claude Code), or behind a gateway that forwards a per-person token |
| token expiry and last use | next | what the tokens file leaves out; may move it to SQLite |
| `trusted-header` | later | behind a login proxy that sets a user header, from listed addresses only |
| introspection | later | providers whose access tokens are not JWTs (RFC 7662) |
| web admin | later | after the CLI, with its own login |

**Tools:** read-only. Write tools are out of v1. The candidates, most
useful first:
`get_budget_month`, `get_spending_summary`, `search_transactions`,
`list_accounts`, `list_schedules`, `get_category_trend`,
`get_net_worth`, `list_categories`, `list_budget_months`, `list_payees`.
`list_accounts` comes first because it is the simplest whole path, not
the most useful.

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

Checked on 2026-12-21, and the first and third again on 2026-12-22 (the
client pages of phase 9 cite the docs); re-check before relying on any
of it.

- **claude.ai and the Claude apps** reach a remote server from
  Anthropic's servers, not the person's device, through a custom
  connector. OAuth works with a pre-registered client: the connector's
  settings take a client ID and secret. A connector can also send a
  fixed header instead, so on a personal plan the `tokens` mode serves
  it. On a Team or Enterprise plan that header is one for the whole
  organization, so there it would make everyone one person.
- **Claude Code** runs servers over stdio, and reaches remote servers
  over HTTP with its own OAuth sign-in or a fixed header. Unverified:
  whether it can use a pre-registered client ID and secret when the
  provider has no dynamic registration.
- **ChatGPT** reaches remote servers from OpenAI's servers, on the web
  only. Its docs list predefined OAuth clients, dynamic client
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

Rules every tool follows, each one an easy way to get the numbers
wrong:

- say how splits are counted (by children, never parent and children
  both);
- a transfer is not spending, except a categorized transfer into an
  off-budget account;
- write date ranges with `$and` (a `{$gte, $lte}` pair on one field
  drops the upper bound);
- income is a category's flag, not its group's;
- return integer cents and a formatted amount in the budget's currency;
- an unknown id or name is an error, never an empty result;
- say what was left out (hidden, closed, off-budget) and why;
- totals cover every match, not one page.

## The seed budget

The end-to-end budget is invented, and its right answers are known.
It grows toward these cases, each a way a report can go wrong. Check
each behaviour against Actual's source at the pinned version before
relying on it.

1. Amounts with float traps (19.99, 8.115), and a budget in a currency
   with no decimals (JPY), to pin how amounts are scaled.
2. A split purchase across two categories, one of which has no other
   transactions that month, so losing split children loses a category.
3. A refund in a spending category, and a reimbursement that makes a
   category's net positive for the month.
4. A transfer between two on-budget accounts, created with both sides
   (`runTransfers: true`): neither side is spending.
5. A categorized transfer from an on-budget to an off-budget account:
   spending in its category.
6. An off-budget account with its own activity: out of spending, in net
   worth.
7. A closed account with history in a past month: counted then, absent
   from current accounts.
8. A deleted account whose transactions remain, if the API allows it;
   otherwise say why it was skipped.
9. Starting balances on each account: not income, not uncategorized.
10. An income category inside a spending group (income is the
    category's flag), created with the flag set explicitly.
11. A hidden category with spending, a hidden group, an empty group.
12. Uncategorized rows: a real expense (must be found) next to a
    transfer, a split parent, a starting balance and an off-budget row
    (must not be).
13. Budget months: at least three months budgeted, an overspent
    category, carryover on for one category, an amount held for next
    month, income received.
14. Uncleared and reconciled rows in one account, so "all" and "cleared
    only" differ by a known amount.
15. A future-dated transaction and a scheduled future payment, so
    "balance now" and "including scheduled" differ by a known amount;
    which one Actual's own app shows is to be checked in its source.
16. Schedules: monthly posted this month, monthly due but not posted,
    an amount range, weekly, one-off, completed.
17. Transactions on the first and last day of a month (a 30-day month
    and February): a range ending on day B excludes B+1.
18. Size: a generator for thousands of transactions, to check limits,
    paging and totals over every match. "Today" frozen in the tests.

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
(one hidden or closed), transactions, a split, a transfer. The seed
grows toward the cases in "The seed budget" below; phase 1 needs the
ones its read touches, and each later tool adds the ones it depends on. The Actual
server image and `@actual-app/api` are pinned to matching versions.
Actual's API has no hidden flag on accounts (only off budget and
closed), so the seed has a closed account.

Done: an end-to-end test opens the seeded budget through the adapter
and reads it back correctly; it runs in CI.

### Phase 2: the first tool, over stdio

`list_accounts`: each account with its balance, hidden and closed
accounts handled as Actual shows them, amounts converted from integer
cents. The MCP server over stdio; tests drive it with the SDK's own
client: `tools/list`, then `tools/call`, numbers checked against the
seed.

Done: the end-to-end test passes through real MCP.

Built (#3), reviewed, findings fixed: the MCP SDK is v2
([0006](../decisions/0006-mcp-sdk-v2.md)). Each call opens a fresh
copy of the budget, so answers are current. Balances are the app's
(splits as their parent); the totals are the app's sidebar totals,
which count split children, so they can differ from the sum of the
balances (user B's seed pins it). Closed accounts are left out unless
asked for, and the answer says so; the closed wallet holds money, so
the totals' closed filters are pinned. A signal or a crash removes the
budget's local copy before the exit, even mid-read, and each start
sweeps copies a killed run left. Amounts are integer cents plus the
app's own formatting of them (currency, number format, symbol position;
the seed has a budget in euros and one in yen). Account groups (new in
26.12) are left out: the app's sidebar doesn't show them yet.

### Phase 3: first real use

Configured by environment variables (server URL, credential, budget),
never logged. A README section on running it from Claude Code over
stdio, and the privacy note: what a tool returns goes to the client's
model provider.

Done: someone asks Claude Code for their account balances from their
own Actual and gets the right answer. **This is the first usable
tool.**

Built (#4), reviewed, findings fixed: the variables are one list in `src/config.ts`,
which the README's table follows (a test checks it); a malformed value
is refused naming the variable, never echoing it, with the adapter's
own shape checks (`src/actual/connection.ts`). Before serving, the
server opens the budget once (`src/startup-check.ts`) and exits on a
failure with the variable to check. Claude Code 2.1.353 starts a server
that exits at start a second time, inside its one 30-second wait, so
the check's limit is 12 seconds by default
(`ACTUAL_START_TIMEOUT_SECONDS`): measured, both runs log the reason
and Claude Code reports `Connection closed` at about 25 seconds. A 429
from Actual's rate limit (500 requests a minute per address), which
Actual's library reports as a network or file failure, is found by
asking the server's `/health` after a failed open: `rate-limited`.
The README's steps were run for real against the seeded container in a
throwaway Claude Code 2.1.353 configuration (`claude mcp get`
connected for both people, and failed with the reason in Claude Code's
log for a wrong sync id and for a silent server). Left for the user:
their own Actual, key and question.

The check downloads the whole budget at every start: each Claude Code
session, `claude mcp get` and `claude mcp list`, twice for a failed
start. Before budgets with years of history are tried, measure how long
one takes to open; if it nears the limit, the check could read less
than a download (a file-info request), or run after the handshake.

In stdio mode there is one person, so phases 1 to 3 run the adapter in
the same process. It sits behind an interface so that phase 4 swaps in
a worker per person without touching the tools.

### Phase 4: a worker per person, and the principal map

Status: done (#5)

Still stdio, still no auth mode: a principal is chosen by
configuration, so the machinery is built and proven before HTTP
(phase 5) and `oidc` (phase 7) put a request in front of it. The
process model and how credentials reach a worker are
[0007](../decisions/0007-a-worker-per-person.md).

What it builds:

- **The principal map** (`src/principals/map.ts`), from one of two
  configurations, never both:
  - the **one-person form**, phase 3's variables unchanged
    (`ACTUAL_SERVER_URL`, `ACTUAL_API_KEY`, `ACTUAL_SYNC_ID`,
    `ACTUAL_ENCRYPTION_PASSWORD`): a map of one;
  - the **principals file** (`ACTUAL_PRINCIPALS_FILE`): JSON, per
    person an id, the Actual server URL, the sync id, and the *paths*
    of the files holding the API key and the encryption password. No
    secret is in the file; a field that would hold one is refused.
    Over stdio, `ACTUAL_PRINCIPAL` names the person served.
  An empty, malformed or duplicated map refuses to start; an id that
  matches no one, or two, is refused before any worker is touched.
- **A worker process per principal** (`child_process.fork`, IPC):
  `src/worker.ts` is its entry, the only process that loads Actual's
  library; the main process never does. Started for one read, it
  reads the person's secret files itself, opens and reads the budget,
  answers over IPC (`src/principals/protocol.ts`), and ends with the
  read, its copy removed as it exits
  ([0010](../decisions/0010-a-worker-per-read.md)).
- **A budget source over the worker** (`src/principals/worker-source.ts`),
  the adapter's `BudgetSource` interface, so `BudgetAccess` and the
  tools are unchanged. It queues a person's reads, whoever asks
  (`turns.ts`: the head of the line waits at most
  `ACTUAL_READ_TIMEOUT_SECONDS` for the read ahead, and at most 8
  wait); ends a worker whose open failed; kills a worker that
  doesn't answer a request in time (the same setting, its start
  included); and sweeps the copies a dead worker left, at once.
- **A pool** (`src/principals/pool.ts`): one source per principal,
  made on first use, refusals before anything is made, and one `stop`
  for all.
- The log names the principal.

Done means:

- unit tests for the map, the resolver, the protocol, the worker's
  loop and the source (crash, hang, a worker per read, the queue)
  with fakes;
- end-to-end, with user A and user B and real workers: each sees only their
  own budget, both at once; an unknown or ambiguous principal is
  refused with no worker started; killing one person's worker mid-read
  fails that read only, sweeps its copy, and the next read restarts
  it; a hung worker is killed and swept; each read's worker is gone
  with its copy once answered, and two reads for one person take
  turns; no secret
  is in a worker's start message (file form), its environment, or the
  main process's log;
- over stdio: the principals file serves the person named, each form
  refuses the other, and phase 3's suite passes unchanged in the
  one-person form;
- mutation checks: removing each refusal or the sweep fails a test.

Built (#5), reviewed, findings fixed. The main process never loads Actual's library
(`src/process-boundary.test.ts` walks its imports). A worker starts in
about 140 ms (fork to ready, macOS, Node 24.14 and 26.15 alike). Each
mutation of a refusal, the pool's keying, the sweep, the read timeout,
the start timeout, the queue and its timeout, the restart, the
environment filter, the worker's `disconnect` and `SIGHUP` exits, the
main process's stop on a signal (`SIGTERM`, `SIGHUP`), the stdout and
stderr of a fork, and the channel's hold fails at least one test; the
stop only bites with the worker stuck (`SIGSTOP`), since a worker
whose parent leaves exits by itself. A worker's stderr is piped and
its text never logged, and the adapter waits for its own writes before
removing a copy ([0009](../decisions/0009-no-free-text-from-the-library.md),
from a CI failure on main). The library's own unawaited write, which a
budget renamed since its upload triggers, ends with the worker: a
worker per read ([0010](../decisions/0010-a-worker-per-read.md), from
the review). A budget whose file says it was last uploaded long ago
gets no upload when read (`test/e2e/no-upload.test.ts`, 0004). The
README's steps 4 and 5 were run again, for real, in a throwaway Claude
Code 2.1.353 configuration against the seeded container: `Connected`
for user A and for user B (encrypted). Run on Node 26.15. Left out: no auth
mode (a principal is chosen by `ACTUAL_PRINCIPAL`), no HTTP, and no
separate OS user per worker (0007, Alternatives). The test reading a
worker's environment from `/proc` runs on Linux only (`skipIf`); on
macOS `fork.test.ts` checks the filter instead.

### Phase 5: HTTP and tokens

Status: done (#6)

The first form several people share: one server, Streamable HTTP, a
bearer token per person (or per device). stdio stays as it is.

What it builds:

- **The auth interface** (`src/auth/types.ts`): the request's headers
  in; a principal's id, a refusal (a log code and the
  `WWW-Authenticate` challenge to answer with) or "can't tell now"
  out. `oidc` (phase 7) is another module behind it.
- **The `tokens` mode** (`src/auth/tokens.ts`) over a **tokens file**
  (`ACTUAL_TOKENS_FILE`, [0011](../decisions/0011-tokens-as-hashes-in-a-file.md)):
  the SHA-256 of each token and the principal it is for, never a
  token. Read again for each request, so a revoked token stops at
  once, without a restart.
- **A CLI** (`src/cli/`), the only way to administer tokens:
  `token create <person>`, `token list`, `token revoke <id>`. No HTTP
  endpoint makes, lists or revokes one.
- **The HTTP transport** (`src/transport/http.ts`,
  [0012](../decisions/0012-stateless-http-on-node-http.md)): one path,
  `/mcp`, on `node:http`, with the SDK's handler. In order, each step
  before anything later runs: Host, Origin, path, token, principal,
  and only then the body, with a size limit.
- **Configuration:** `ACTUAL_HTTP_PORT` serves HTTP instead of stdio;
  it needs a principals file and a tokens file, and refuses
  `ACTUAL_PRINCIPAL`, which is stdio's choice of person.

Decided here, left open by earlier phases:

- **Stateless is enough** (0006 left it open): the tools are read-only
  and nothing is sent outside an answer.
- **The line for one person** (`src/principals/turns.ts`): whether 8
  waiting fits what clients send at once is measured with Claude Code.
  It didn't: asked for 14 reads at once, Claude Code 2.1.354 got `busy`
  for two. It is 20 now, room for two such clients of one person, and
  stays a constant, not a setting, until someone needs it.

Done means:

- unit tests, with fakes: the tokens file, the authenticator, the CLI,
  the configuration's two transports, the pool after a stop;
- end-to-end, over real HTTP with real workers, both protocol eras:
  user A's and user B's tokens each reach only their own budget, both at
  once; one person's reads take turns while the other's go on; a full
  line answers `busy`;
- refused with no worker started and no request to Actual: no token, a
  malformed one, an unknown one, a revoked one, two `Authorization`
  headers, a token for a person not served, a foreign Host or Origin;
  a body over the limit is a 413;
- a missing or bad token is a 401 with a challenge; a tokens file that
  became unreadable is a 503, so a client can tell the two apart;
- refuses to start: no tokens file, one with no tokens, a malformed
  one, one hash twice, a token for a person the principals file
  doesn't have;
- no token in the log, the tokens file, or the answers;
- Claude Code connects over HTTP with a header token, following the
  README, for real; phase 3's and 4's stdio suites pass unchanged;
- mutation checks: removing each refusal fails a test.

Built (#6), reviewed, findings fixed (0012 has what changed: a log that
never waits, refusals answered before the connection closes, no
subscription streams, auth modes chosen by configuration). Each refusal,
limit and timeout above removed by itself fails a test, but the SDK's
two settings for a body of undeclared size, which back each other:
removed together, they do. Claude Code 2.1.354 was run for real against
the seeded container: in a throwaway configuration, `claude mcp get`
connected with user A's and with user B's token, and named the 401 of an
unknown token and the 503 of a broken tokens file; with a configuration
given for one run, it asked `list_accounts` and answered from user A's
budget. Not run: the README's step that pipes the configuration to
`claude mcp add-json`, which Claude Code refuses inside a session; the
same configuration was added with `claude mcp add`. Left out: token
expiry and last use, taking a read out of the line when its client goes
away, rate limits on refusals (0012), and a health endpoint, which phase
6 may want for its image. claude.ai and ChatGPT are checked against
stateless HTTP in phase 7, with `oidc`.

### Phase 6: packaging and releases

Status: done (#7); every release since 0.1.0 went out this way

A container image anyone can run, and releases made by merging a pull
request, never from a laptop. The choices are
[0013](../decisions/0013-releases-and-the-image.md).

What it builds:

- **The image** (`Dockerfile`): on Node 26's slim image, pinned by
  version and digest, production dependencies only, for amd64 and
  arm64. It serves HTTP
  (stdio stays the README's local install), as a user without
  privileges, or as any other user it is told to run as. `/config`
  holds the principals file and the secrets, mounted read-only; `/data`
  the tokens file, which the `token` command replaces; `/tmp` the
  budget copies, which can be memory only. It works with a read-only
  root filesystem and no capabilities.
- **A health check** that fits stateless HTTP: `GET /health` answers
  200 to anyone the `Host` check lets in, and says only that the server
  answers. It reads no file and touches no budget: a restart fixes
  neither a broken tokens file nor an Actual that is down. The program's
  `health` command asks it, as the image has no `curl`.
- **No terminal**, ever, for the server (0012): the docs say so.
- **A smoke test of the built image** (`test/image/`, `pnpm
  test:image`) against the seeded Actual, on every push and pull
  request.
- **Releases with release-please**: it keeps a release PR open with the
  next version from the Conventional Commits, `CHANGELOG.md` and
  `package.json`'s version. Merging it makes the tag and the GitHub
  Release; the same workflow then builds the image, since a tag pushed
  with GitHub's own token starts no other workflow. The image is pushed
  without a tag, smoke-tested on both architectures, attested, and only
  then tagged with its exact and minor version (the minor one only for
  the newest release of its minor); there is no `latest`.
  Old untagged images are pruned.
- **Renovate**: the base image joins the "Node" group, by digest. What
  ships in the image (the production dependencies, the base image) is
  committed as `fix(deps)`, so an update of it asks for a release;
  `chore(deps)` doesn't.

Done means:

- CI builds the image and the smoke test shows: it becomes healthy by
  its own health check; a tokens request is answered from that person's
  budget; a wrong and a revoked token are refused; no copy is left after
  a read; SIGTERM during a read ends it with exit code 0 and no copy
  left; it doesn't run as root; no token or key is in its log; it holds
  no source or development dependency;
- the image builds for amd64 and arm64;
- Renovate, run locally, finds the base image and puts it in the "Node"
  group, with its digest;
- the README's container commands were run as written;
- **at the first real release only:** merging a release PR gives a tag, a
  GitHub Release, a changelog entry and the image with its two tags,
  verified with `gh attestation verify`.

Built (#7), reviewed, findings fixed. Checked without a release: the image built and passed its
smoke test for arm64 and, emulated, for amd64, on macOS; the publish
sequence (push by digest, then tag) kept the digest against a local
registry; release-please's own engine, run dry on this history, proposes
0.1.0; Renovate, run locally, moves the base image and the Volta pin in
one branch. Only the first real release can show the rest: the
workflow's permissions, GHCR, the attestation and the pruning.

Not in this phase: the npm package for stdio, published the same way
once the repo is public. Dependency updates with Renovate were brought
forward to 2026-12-21 (`renovate.json` has the rules). Since 2026-12-22
both run as this repository's own GitHub App
([0014](../decisions/0014-an-app-for-the-bots.md)); only a run on GitHub
can show that.

### Phase 7: signing in with OAuth

Status: done (#8); connected from claude.ai, ChatGPT and Claude Code, each through its own client at the provider

The second auth mode for HTTP, `oidc`: each person signs in at an OIDC
provider that the deployment already has, and their client sends the
access token it got there. This server is an OAuth 2.1 *resource
server* only: it verifies tokens, and issues none. The rules are the MCP
authorization specification's, 2026-07-28 and 2025-11-25 (read on
2026-12-22), which agree on what a server must do:

- serve the protected-resource metadata of RFC 9728, naming at least one
  authorization server;
- answer a missing or invalid token, an expired one included, with a 401
  whose challenge points to that metadata (`resource_metadata`), and
  should name the scopes to ask for;
- accept only tokens issued for it (the audience), and pass none on;
- never take a token from the URL.

What it builds:

- **The `oidc` mode**, a module behind `Authenticator`
  ([0016](../decisions/0016-oidc-a-resource-server.md)):
  - `provider-keys.ts`: the provider's keys, found by discovery, kept for
    a while and read again when a token names a key not among them;
  - `access-token.ts`: a token to its claims or a refusal: signature,
    allowed algorithms, issuer, audience, times;
  - `claim.ts`: the claim that says who it is, `sub` unless configured,
    to one person of the principals file, or a refusal;
  - `oidc.ts`: the mode itself, and the metadata document;
  - `oidc-config.ts`: what it is configured with, checked at start.
- **The mapping:** an entry of the principals file gets `oidcIdentity`,
  the value the claim has for that person. `ACTUAL_OIDC_CLAIM` names the
  claim: a top-level one by its name, or one inside another by a JSON
  Pointer. A provider whose `sub` is opaque, or encodes something else,
  needs no code of its own: the value is compared as it is, or another
  claim is chosen. A claim that is a list (groups) matches by any of its
  values, and whoever matches two people is refused.
- **Configuration:** `ACTUAL_OIDC_ISSUER`, `ACTUAL_OIDC_PUBLIC_URL`,
  `ACTUAL_OIDC_AUDIENCE`, `ACTUAL_OIDC_CLAIM`, `ACTUAL_OIDC_SCOPES`.
- **Origins get a setting of their own,** `ACTUAL_HTTP_ALLOWED_ORIGINS`
  ([0017](../decisions/0017-origins-have-their-own-setting.md)), left
  open by phase 9: allowing `claude.ai` as a `Host` to let its `Origin`
  in allowed too much.
- **The docs:** a page for the mode with its sequence diagram, the client
  pages, and every "not built yet" gone.

Out of scope: opaque tokens (RFC 7662, "later" in the table above),
several providers at once, scopes as permissions (every tool reads), and
running a provider.

Done means:

- unit tests for each refusal: no token, two, malformed, a forged
  signature, `none`, an HMAC keyed with the public key, an algorithm not
  allowed, an unknown key, a wrong issuer, a wrong audience, expired, not
  valid yet, another kind of JWT, a claim missing or not text, an email
  not verified, nobody's identity, two people's;
- the keys: read once for many tokens, read again after a rotation, not
  more often than the limit however many bad tokens come, and a 503, not
  a 401, when the provider can't be read;
- refuses to start: a missing or malformed setting, no identity in the
  principals file, one identity for two people, a setting of another
  auth mode;
- end to end with Dex and Keycloak in containers, through the MCP SDK's
  own client signing in from nothing but this server's address: user A
  and user B each reach only their own budget; someone the provider knows
  and the principals file doesn't gets a 403; a token the same provider
  made for another service gets a 401; no worker started and Actual not
  asked for any refusal;
- the `tokens` and stdio suites pass unchanged;
- no token in the log or an answer;
- mutation checks: removing each check fails a test;
- claude.ai, Claude Code and ChatGPT, each connected for real by the user
  (their accounts): listed on the issue.

### Phase 8: the rest of the read-only tools

Status: done (#9)

Done after phase 6 (see the order
below). What is counted and how answers are shaped is
[decision 0015](../decisions/0015-what-the-tools-count.md).

| tool | answers | from |
| --- | --- | --- |
| `get_budget_month` | one month: totals, groups, categories | the budget page's cells |
| `list_budget_months` | the months there are, each one's totals | the same |
| `get_category_trend` | one category by month, total and average | the same |
| `get_spending_summary` | spending in a period, by category, group, payee or account | transactions |
| `search_transactions` | the rows that match every filter, and their totals | transactions |
| `get_net_worth` | assets, debts and net worth by month | transactions |
| `list_schedules` | scheduled payments, their standing and what is ahead | schedules |
| `list_categories`, `list_payees` | names and ids | the lists themselves |

Done when each is a module of its own in the registry; each one's
numbers match answers worked out by hand on a seeded budget, and
Actual's own app on the same budget; reading through any of them leaves
the server's copy as it was; and the seed covers "The seed budget"
above. Of that list, case 8 is a deleted account, whose rows Actual
deletes with it: the tests check that nothing of it is counted.

### Phase 9: docs per auth mode and per client

Status: done (#10)

Someone who has never seen this repository can choose an auth mode,
set it up, connect their client, and know who can read their budget,
from the docs alone. The README had grown to hold all of it; it becomes
the way in, and each subject gets one page. Nothing is said twice: a
page links to the one that has it.

What it builds:

- **`docs/auth/`**: an overview (which mode for whom, and that `oidc`
  isn't built yet), and a page each for `stdio` and `tokens`: when to
  use it, how to set it up, its flow as a sequence diagram, and the
  mistakes it invites. `oidc`'s page comes with phase 7.
- **`docs/clients/`**: Claude Code; claude.ai and the Claude apps;
  ChatGPT. How to connect, what each supports, what the person sees.
  What a client does is taken from its official docs, linked, with the
  date it was read; what was run here says so, and what needs an account
  of the user's says that it was not run.
- **`docs/actual-key.md`**: making an Actual API key and finding the Sync
  ID, which every mode needs.
- **`docs/how-it-works.md`**: the layers a request goes through, a
  worker's life for one read, and who holds which secret, as diagrams.
- **`docs/privacy.md`**: where the answers go and stay for each client,
  and what whoever runs the server can read.
- **The README** says what the server is and where to start, and points to
  the rest; the tools, the settings, writes, the principals file and the
  container have a page each. Its
  warning says what works now, what doesn't, and that it goes with 1.0.

Found while reading the clients' docs: claude.ai doesn't need OAuth on a
personal plan (above), so only ChatGPT, and Claude on a Team or
Enterprise plan, wait for `oidc` or need an OAuth proxy in front.

Out of scope: `oidc`'s pages and diagram (phase 7), and any change to
the server.

Done means:

- each page above exists, and every link and anchor between them works;
- each diagram renders, and agrees with the code it shows;
- a session that has only the docs follows every step for `stdio`,
  `tokens` and Claude Code against the seeded Actual, in a throwaway
  Claude Code configuration, and what it stumbles on is fixed;
- the steps that need a claude.ai or ChatGPT account are listed for the
  user on the issue;
- the settings table still matches `src/config.ts` (its test).

Built (#10). A session with only the docs followed the steps for `stdio`
(both forms), `tokens` and Claude Code 2.1.355 against the seeded Actual,
for user A and user B, and reproduced every row of the HTTP table; what
it stumbled on is fixed, and the changed steps were run again. Not run:
the piped `claude mcp add-json`, which Claude Code refuses inside a
session (its JSON was checked, and the same server added with `claude mcp
add`); a question asked through Claude Code, which needs a login; the
container's steps, run in phase 6 and unchanged; claude.ai with
a token of its own, and ChatGPT, which need the user's accounts (claude.ai
was tried through an OAuth proxy, and answered). The pages say so.

### After the first tool

4. **A worker per person** and the principal map: phase 4, above.
5. **HTTP and `tokens`**: phase 5, above.
6. **Packaging and releases**: phase 6, above.

   **Order after phase 6: phase 8, phase 9, phase 7, then the write
   tools (phase 10, `write-tools.md`) last** (decided 2026-12-22). The
   tools are what make the server useful, and an OAuth proxy in front
   can already do the login, so `oidc` comes after the docs; phase 9
   documents stdio and tokens, and phase 7 adds the `oidc` pages to
   those docs itself. The write tools wait until v1 is whole. The
   numbers stay as they are.
7. **`oidc`**: phase 7, above.
8. **The rest of the v1 tools**: phase 8, above.
9. **Docs:** phase 9, above.

## Open questions

- ~~The license.~~ MIT, chosen 2026-12-22 (`LICENSE`). The repo became
  public on 2026-12-21, before the first release.
- ~~How a person's Actual credential is provided.~~ Decided in
  [0005](../decisions/0005-per-person-api-keys-only.md): an Actual API
  key, made by the person and scoped by the server to their budgets.

## Done means

The three clients in scope connect and answer from the right budget for
two different people on one deployment, and the end-to-end suite proves
that neither can reach the other's budget, in every auth mode v1 ships.
