# Phase 11: a page where people enroll themselves

Status: in progress; steps 1 to 8 are built and reviewed (step 9), the
findings fixed or answered on
[#21](https://github.com/carlosrberto/actual-budget-mcp/issues/21). Left: the
user's own enrollment.
Updated: 2026-12-22

## Why

Adding a person takes whoever runs the server four errands: get the person's
Actual key, find their identity at the provider, write an entry, restart. The
key travels through somebody else's hands on the way. With this phase a person
opens a page, signs in, pastes their key and picks a budget. Whoever runs the
server only says who may.

## What is being built

An optional part of the HTTP server in the `oidc` mode, turned on by naming a
database. The choices are decisions:

| what | decision |
| --- | --- |
| the store: one row per person, SQLite through `node:sqlite` | [0020](../decisions/0020-enrolled-people-in-node-sqlite.md) |
| keys at rest: AES-256-GCM bound to the row, rotation, backups | [0021](../decisions/0021-keys-at-rest-are-sealed.md) |
| signing in, sessions, forms, limits, the log | [0022](../decisions/0022-the-pages-sessions-and-requests.md) |
| who may enroll; writes off until an admin turns them on | [0023](../decisions/0023-who-may-enroll.md) |
| what an admin sees and does | [0024](../decisions/0024-the-admin-view.md) |
| the principals file beside it, moving, stdio | [0025](../decisions/0025-the-file-and-the-database-together.md) |
| the `tokens` mode has no page | [0026](../decisions/0026-the-page-needs-oidc.md) |
| what the page says to type in an AI client | [0027](../decisions/0027-connection-details-are-a-list.md), [0031](../decisions/0031-connection-details-by-client-and-from-files.md) |

**Out of scope:** issuing tokens, registering clients at the provider,
several Actual servers or several budgets for one enrolled person, enrolling a
group, importing the principals file, scripts in the page, translations.

## Enrolling

```mermaid
sequenceDiagram
    actor P as Person's browser
    participant S as Main process
    participant O as OIDC provider
    participant W as A worker
    participant A as Actual server
    P->>S: GET /enroll/sign-in
    S-->>P: to the provider (state, nonce, PKCE sealed in a cookie)
    P->>O: signs in
    O-->>P: back, with a code
    P->>S: GET /enroll/callback
    S->>O: the code and the PKCE verifier
    O-->>S: ID token
    Note over S: signature, nonce, audience,<br/>one person, the rule of who may
    S-->>P: a new session
    P->>S: POST /enroll/key (the Actual key)
    S->>W: the server's address and the key
    W->>A: which budgets?
    A-->>W: those the key opens
    W-->>S: names, Sync IDs, encrypted or not
    S-->>P: pick one
    P->>S: POST /enroll/budget (and the encryption password, if any)
    S->>W: open it, as a read does
    W->>A: download
    W-->>S: it opens
    Note over S: seals the key to the row, writes off
    S-->>P: enrolled: the address, and the details to connect
```

The listing alone doesn't prove that an encrypted budget opens, hence the
second worker. Nothing is written until it did. Each worker ends after its one
job (decision 0010).

## A request, once enrolled

```mermaid
flowchart TD
    R[request] --> H{"Host allowed,<br/>Origin allowed"}
    H -- no --> X403[403]
    H -- yes --> PA{path}
    PA -- "/enroll…" --> PG["the page: its own checks<br/>(decision 0022)"]
    PA -- "/mcp" --> T{"access token<br/>verified"}
    T -- no --> X401[401]
    T -- yes --> D["the directory: who has this identity?"]
    F[(principals file,<br/>read at start)] --> D
    DB[(database,<br/>read now)] --> D
    D -- "no one, two, or disabled" --> X403b[403]
    D -- "the database can't be read" --> X503[503]
    D -- one --> PL["the pool: the source of this person,<br/>at this stamp"]
    PL -- "to start a worker" --> U["opens the row's seal"]
    U --> W["the person's worker"]
    PG -- "a change: stop the old source" --> PL
```

## The data

One table, `people`, `STRICT`; `user_version` 1. Times are ISO 8601 text, UTC.

| column | what |
| --- | --- |
| `id` text, primary key | `u-` and 16 hexadecimal digits of the SHA-256 of `JSON.stringify([issuer, claim, identity])` |
| `issuer`, `claim`, `identity` text, unique together | who they are at the provider; the claim as configured |
| `label` text | the name to show an admin: `name`, else `preferred_username`, else `email`, else empty; cut to 100 characters, control characters removed; never compared |
| `server_url` text | the Actual server the key was given for |
| `sync_id` text, null | the budget |
| `key_id` text, null | which sealing key: 16 hexadecimal digits |
| `sealed` blob, null | nonce (12 bytes), ciphertext, tag (16 bytes) of `{"apiKey", "encryptionPassword"?}` |
| `writes` integer, 0 or 1 | off by default |
| `disabled` integer, 0 or 1 | set by an admin |
| `revision` integer | one more at each change of the row by the server, but for `label` |
| `created_at`, `changed_at` text | |

`sync_id`, `key_id` and `sealed` are all null or none is (a `CHECK`): null is a
disabled person who took their key away. The additional data of the seal is
`JSON.stringify([1, id, issuer, claim, identity, server_url, sync_id, writes])`.
A deleted person who comes back starts at a revision taken from the clock, so
that the pool can't mistake the new row for the old.

## The routes

All under the public address without its `/mcp`; the server itself sees them at
the root, as it does `/mcp`. HTML, but for the style sheet.

| route | who | what |
| --- | --- | --- |
| `GET /enroll` | anyone | signed out: what this is, and "sign in". Signed in: their state, and the forms for it |
| `GET /enroll/style.css` | anyone | the style sheet |
| `GET /enroll/sign-in` | anyone | 303 to the provider |
| `GET /enroll/callback` | whoever has the sign-in cookie | 303 to `/enroll`, with a session; or a page that says why not |
| `POST /enroll/key` | allowed, not disabled, not in the file | checks a key; the budgets to pick from |
| `POST /enroll/budget` | the same, with a key just checked | opens the budget, then stores |
| `POST /enroll/remove` | signed in | deletes the row; of a disabled one, only the key |
| `POST /enroll/sign-out` | signed in | ends the session |
| `GET /enroll/admin` | an admin | the people |
| `POST /enroll/admin/disable`, `/enable`, `/remove`, `/writes-on`, `/writes-off` | an admin | on the person whose id the form has |

A page that isn't for someone is a 403 that says so; without a session, 303 to
`/enroll`; another method, 405. After a change that worked, 303 to the page it
came from, so that a reload repeats nothing. With the page off, all are 404.

What the page says to someone it refuses is what they can do: ask the server
admin to let them in, or an admin of this server to start their access
again; sign in as someone else; make another key.

## The settings

| variable | required with the page | what |
| --- | --- | --- |
| `ACTUAL_ENROLL_DATABASE` | turns it on | the database's path; made if missing, in a folder that exists |
| `ACTUAL_ENROLL_KEY_FILE` | yes | the sealing keys, one a line, not in the database's folder |
| `ACTUAL_ENROLL_SERVER_URL` | yes | the Actual server of everyone who enrolls |
| `ACTUAL_ENROLL_CLIENT_ID` | yes | the page's client at the provider, not one of `ACTUAL_OIDC_AUDIENCE` |
| `ACTUAL_ENROLL_CLIENT_SECRET_FILE` | no | its secret; none for a public client |
| `ACTUAL_ENROLL_SCOPES` | no | `openid profile email` by default; must have `openid` |
| `ACTUAL_ENROLL_CLAIM` | no | the claim the two lists below are about, `groups` by default |
| `ACTUAL_ENROLL_ALLOWED` | yes | who may enroll: values separated by commas |
| `ACTUAL_ENROLL_ADMINS` | yes | who is an admin: the same |
| `ACTUAL_ENROLL_DETAILS_FILE` | no | what to type in an AI client (0027, 0031) |

Any of them without the first, with `tokens`, or over stdio, refuses to start.
The redirect URI to register at the provider is the public address with
`/enroll/callback` in place of `/mcp`.

`enrollment new-key` prints a sealing key. `enrollment backup <path>` copies the
database while the server runs (`serialize` of `node:sqlite`), and refuses a
path that exists, or that is in the sealing key's folder.

## The modules

New: `src/enrollment/`, which knows people and pages and nothing about MCP.
Each takes its clock, random bytes, fetch and log as arguments.

| module | its one job |
| --- | --- |
| `database.ts` | opens, migrates and locks the file; the only import of `node:sqlite` |
| `people.ts` | the rows: find, enroll, change, remove; plain data out, still sealed |
| `seal.ts`, `key-file.ts`, `place.ts` | seals and opens; reads the keys and finds each by its id; whether a file is beside them |
| `rule.ts` | an ID token's claims to: identity, label, may enroll, is admin; or a refusal |
| `sessions.ts` | sessions, their ends, their CSRF tokens, the key waiting for a budget |
| `limits.ts` | how many checks, by whom, how many at once |
| `request-checks.ts` | a request's headers and form to "go on" or a refusal |
| `html.ts`, `views/` | escaping, and each page as a function from data to text |
| `standing.ts` | how someone signed in stands here, and so whether a key is for them |
| `router.ts` | a request through its checks to its route, and every answer's headers |
| `sign-in-routes.ts`, `enroll-routes.ts`, `admin-routes.ts` | the table above: who may, then what is done, then which page |
| `config.ts`, `variables.ts` | the settings, and what refuses to start |

Changed:

- `src/auth/oidc-sign-in.ts` (new) does the code flow, beside the mode whose
  issuer and keys it uses. `claim.ts` gives the identity apart from the person.
- `src/principals/directory.ts` (new): `find(identity)` and `byId(id)` over
  several lists of people; the file is one, the database another. `oidc.ts`
  asks it instead of a map. An answer is one person, none, more than one,
  disabled, or "can't tell now".
- `src/principals/pool.ts`: a source belongs to an id **and a stamp** (0025); another
  stamp, or `drop(id)`, stops the older source. `http-access.ts` keeps its
  handlers by the same two.
- `src/principals/worker-source.ts`: the spec becomes a function called as each
  worker starts, so that a stored key is opened then, and not kept.
- `src/actual/` and the worker's protocol: `listBudgets`, which starts Actual's
  library with a key and no budget. It must use the handler
  `get-remote-files`, not `getBudgets()`: when the server refuses a key the
  first answers `null` and the second an empty list (`@actual-app/api` 26.12.0,
  `listRemoteFiles`, `api/get-budgets`), and "wrong key" isn't "no budgets".
  Deleted files are left out.
- `src/transport/http.ts`: takes `pages`, a prefix and a handler, asked after the
  `Host` and `Origin` checks. It still knows nothing about people.
- `src/log/`: the event `enroll`, and the field `by`, an admin's id.

## Order of work

Each step ends green (`pnpm lint`, `typecheck`, `test`), is a few small commits,
and leaves the server as it was for whoever doesn't turn the page on.

1. **People looked up, not mapped.** `directory.ts` over the principals file;
   the `oidc` mode, the pool and the handlers use it, with revisions and
   `drop`; the spec as a function. *Tested:* everything there is still passes;
   units with a fake list: found in two lists, disabled, unreadable, a revision
   that changes during a read, an old source stopped once.
2. **The store.** `database.ts`, `people.ts`, `seal.ts`, `key-file.ts`, and the
   `enrollment` command. *Tested* on real files in a temporary folder: each
   column bound by the seal changed in turn and refused; a sealed value moved
   to another row; rotation, and a line dropped too early; a newer schema; a
   second server; a killed one; a backup made during writes, opened and
   searched for the keys in plain text, as is the database after a removal.
   `node:sqlite` is loaded only with the page on (0020).
3. **The settings.** The variables, what refuses to start, both lists of people
   wired in `main.ts`, the optional principals file. *Tested:* a refusal for
   each setting missing, empty or malformed, and for each wrong mode. End to
   end: a row put in by the test is served, and stops being when removed, with
   no restart.
4. **Asking which budgets a key opens.** `listBudgets` through a worker.
   *Tested* against the real Actual: a key for one budget and for two, an
   encrypted one, an unknown key, a revoked key, a server that is away.
5. **Signing in to the page.** `pages` in the transport, `oidc-sign-in.ts`,
   `rule.ts`, `sessions.ts`, `request-checks.ts`; a page that says who you are,
   and signing out. *Tested* with the fake provider: each of `state`, `nonce`,
   `iss`, `aud`, signature, expiry and verifier wrong; a callback used twice, or
   with another browser's cookie; a list as the identity; no rule matched;
   sessions ending each way. At Dex and Keycloak: signing in for real.
6. **Enrolling.** The two forms, removing, replacing a key, `limits.ts`, the
   connection details. *Tested:* the end-to-end list below.
7. **The admin view.** *Tested:* each action, by an admin, by someone who isn't
   one, and by nobody; a person disabled during a read and during a change.
8. **The image and the docs.** The image's start without Node's warning (0020),
   and its smoke test with the page on; a docs page for
   it (setting it up, each provider's client, backup and rotation, stopping
   someone, moving from the file), `privacy.md` (what the database holds and
   who can read it), `how-it-works.md` (both diagrams, who holds which secret),
   `docs/auth/oidc.md`, `docs/settings.md`, the folder READMEs and the layout
   in AGENTS.md.
9. **Review** by a separate session, then the user's own enrollment.

## Tested end to end

In containers: the real Actual, Dex 2.46.1 and Keycloak 26.8.4, as pinned in
`test/harness/`. The browser is a played one (`test/e2e/browser.ts`), whose
cookie jar follows `Secure`, `Path` and `SameSite`, and which sends the headers
a browser does (`Origin`, `Sec-Fetch-Site`).

Both providers get a client for the page, apart from the AI client's, with a
secret at Keycloak and public at Dex. The rule is `groups` at Keycloak, through
a mapper, and `email` at Dex.

- User A enrolls and an MCP client signed in as them reads user A's budget, in
  the same run of the server. User B does the same and reads only B's.
- A key that opens two budgets: only the picked one is served.
- An encrypted budget with the right password, a wrong one and none.
- Someone the rule doesn't allow gets no form, and a forged `POST` stores
  nothing. So does each request of 0022 with one check failing: `Host`,
  `Origin` absent, `null` or another, `Sec-Fetch-Site`, no session, another
  person's CSRF token, a field twice, a body too large.
- Replacing a key, removing it and leaving stop the next request of a client
  that was already connected.
- Writes are absent for a new person, there once an admin turns them on, gone
  after picking another budget.
- A person in the file and in the database is refused; the others aren't.
- A budget and a person named `<script>` are shown as text, and every answer of the
  page has the headers of 0022.
- After it all: no key, encryption password, cookie, code, token or client
  secret is in the log, in the database file or in its backup.

**Mutation-checked:** each guard is taken out by hand and a test must fail: every
item of the seal's additional data, each of the request checks, each check of
the sign-in, the rule, "a list isn't a person", "not in the file", "disabled
stays", "an admin only", and writes going off with another budget.

## Done means

- The end-to-end list passes at both providers, and the mutation check is
  written on #21 with its results.
- With the page off, the server's answers, settings and image behave as before.
- Someone who has only the docs can turn it on, enroll from a browser, back it
  up, rotate the sealing key and stop a person.
- Reviewed by a separate session, its findings fixed or answered on #21.
- The user has enrolled on a real deployment, and has confirmed the defaults
  listed on #21.
