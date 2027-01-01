# test

End-to-end tests against a real Actual server, run by `pnpm test` with
the unit tests (Vitest project `e2e`; Docker needed). `pnpm test:unit`
runs the unit tests only, without Docker.

Vitest runs a file per core, and each starts workers and some a container.
On a machine short of memory that is too much: tests that have nothing
wrong fail with `network-failure`, `write-unconfirmed` or a timeout. Run
fewer at once, `pnpm exec vitest run --project e2e --maxWorkers=5`, before
looking further.

- `global-setup.ts` compiles the server into a directory of the
  run's own, `.e2e-dist-<pid>/` (as `pnpm build` does; gitignored, and
  removed at the end), so two runs don't disturb each other, then starts
  `actualbudget/actual-server` with Testcontainers, seeds the budgets in `seed/`, makes one API key per
  person scoped to that person's budget, and provides the test files
  the server URL, the container id, the ids, the keys and user B's
  encryption password. The server password, keys and encryption
  password are made fresh each run and are never printed.
- Everything reaches Actual through a forwarder in the global setup that
  gives each request another client address. Actual allows 500 requests
  a minute from one, about what the suite makes: past it, tests failed
  with `rate-limited`, or waited for a held request that never came
  (`heldDuring` in `e2e/helpers.ts` now fails at once for that).
- `harness/hold-proxy.ts` sits between a server under test and Actual,
  passing everything through until a test holds the next request for
  one path (the budget download): the stop tests use it so a signal
  always lands while a read is under way, never by timing.
- `harness/` is the server: the pinned images (Actual's and
  Testcontainers' reaper, all by digest), the few HTTP calls the setup
  makes, and `readStoredBudget`, which reads a budget's sync messages
  and file inside the container, to check that nothing wrote to it.
- `seed/` is the seed budgets as data (`budgets.ts`, with their right
  answers written by hand) and the code that writes them through
  Actual's library (`apply.ts`): imported as a file, then changes made
  after the upload, through a normal sync (user B's row, user A's rename),
  and user A's file uploaded again first with an old `lastUploaded`. The cases
  they must have, each a way a report can go wrong, are in
  [seed/README.md](seed/README.md).
- `seed/user-c.ts`, `user-d.ts` and `user-e.ts` are the budgets the
  tools' numbers are checked on: an envelope budget with every awkward
  case, a tracking budget with every kind of schedule, and thousands of
  rows. Their answers are worked out by hand next to the rows.
- `seed/user-f.ts`, `user-g.ts`, `user-h.ts`, `user-i.ts`, `user-j.ts`, `user-m.ts` and `user-q.ts` are the budgets the tests
  change, each by one file: `e2e/writes-user-f.test.ts` makes each change and each
  refusal through MCP and counts the sync messages Actual's server has;
  `writes-user-g.test.ts` does it in yen, encrypted, and loses a change's
  request or its answer with the hold proxy; `writes-user-h.test.ts` has
  splits, transfers, updates, deletes and marking several cleared, and pays
  schedules due today, then lets Actual run them; `writes-user-i.test.ts`
  reconciles accounts, and counts the requests that send it;
  `writes-user-j.test.ts` adds transactions that a rule would change, one rule
  for each thing a rule can do; `writes-user-m.test.ts` and
  `writes-user-m-tracking.test.ts` set and move budgeted amounts, in an
  envelope and a tracking budget; `writes-user-q.test.ts` shows that Actual's
  schedule service would post a payment after our sync and that it is kept
  asleep, and has the five tools of schedules; `writes-user-q-posting.test.ts`
  pays schedules around the day of the run, then lets Actual run them and
  counts the payments; `writes-user-q-ids.test.ts` has schedules with ids that
  Actual takes and wouldn't make, which are refused. `writes-off.test.ts` has
  writes on for one of two people over HTTP. No other test may use these
  budgets, and no other budget may be changed.
- `seed/user-r.ts` has four budgets for budget automations, each changed by one
  file: `e2e/automations-contract.test.ts` holds Actual to what was read of a
  feature it calls experimental, with a category for each kind and its exact
  amount; `writes-user-r.test.ts` creates, deletes and applies them, with too
  little money and with lines in a category's notes; `writes-user-r-refill.test.ts`
  fills categories up to an amount, with money left over and without, and takes
  out what is over; `writes-user-r-tracking.test.ts`
  does it in a tracking budget, where income has them too.
- `seed/user-s.ts` has the budgets for categories, each changed by one file:
  `e2e/categories-contract.test.ts` holds Actual to what was read of the commands
  that move, change and delete them; `writes-user-s.test.ts` does it by the tools,
  with hidden ones, an emoji, and one that has transactions, budgeted amounts and
  a rule; `writes-user-s-groups.test.ts` does it to their groups;
  `writes-user-s-tracking.test.ts` deletes income, which has budgeted
  amounts there.
- `seed/user-t.ts` has the budgets for rules, each changed by one file:
  `e2e/rules-contract.test.ts` holds Actual to what was read of the commands that
  change them and of how it runs them; `writes-user-t.test.ts` does it by the
  tools, with rules that are read-only here, a schedule's, and transactions that
  the rules then fill in.
- `seed/user-u.ts` has the budgets for merging payees, each changed by one file:
  `e2e/payees-contract.test.ts` holds Actual to what was read of a merge, and of
  what it does in silence; `writes-user-u.test.ts` does it by the tool, with a
  split, rules that then disagree, and a schedule.
- `seed/user-n.ts` is a November of bank statement lines, each kind a
  statement meets, worked out by hand next to the rows:
  `e2e/statements-user-n.test.ts` alone compares it, adds what is missing,
  loses an answer, and reconciles the account with the bank.
- `seed/several.ts` has four small budgets, for users K and L, who have two
  each (0036): `e2e/several-budgets.test.ts` alone reads and changes them. Both
  people call theirs by the same names. User K has one key for both, one of
  them encrypted and only read; user L has a key each, and changes both.
- `e2e/tools-user-*.test.ts` run the tools over real workers on those
  budgets, on a day the test chooses (`e2e/tools.ts`).
  `e2e/mcp-tools.test.ts` asks every tool of the registry once through
  MCP; a new tool fails there until it has arguments
  (`e2e/tool-args.ts`).
- `e2e/tools-write-nothing-*.test.ts` run every tool in the test's own
  process and look at the copy itself after each: a change through
  Actual's library is a row in the copy's `messages_crdt` at once,
  whether or not it is ever sent. What the server stores can't show it:
  a worker exits before the library's delayed sync.
- `e2e/workers-isolation.test.ts` plays the main process itself: user A
  and user B in one principal map, real workers forked from the compiled
  `worker.js`, read through the pool and the unchanged tools. Each sees
  only their own budget; an unknown or ambiguous principal starts no
  worker; one person's killed or hung worker fails that read only and
  is swept; each read's worker is gone with its copy once answered,
  and two reads for one person take turns; no secret is in what a
  worker is sent. `e2e/workers-late-write.test.ts` holds the library's
  own unawaited write (user A's budget is renamed after its upload) past
  the read's end (0010); `e2e/no-upload.test.ts` reads a budget whose
  file says it was last uploaded long ago and sees no upload (0004);
  `e2e/fork.test.ts` forks small scripts to check a fork's stdout,
  stderr, backlog and channel hold.
  `e2e/mcp-principals.test.ts` runs the built server with a principals
  file over stdio.
- `e2e/` is one file per process: each file runs in its own child
  process, and the adapter lets a process serve one connection only, so
  a test that needs another person or credential is another file.
- `e2e/mcp-http.test.ts` runs the compiled server over HTTP
  (`e2e/http.ts`): a principals file for user A and user B, tokens made with
  the server's own `token` command, and the SDK's client with a header
  token. Actual is behind the hold proxy, so a test can hold one
  person's read while the other's goes on, and see that a refused
  request asked Actual nothing.
- `e2e/enrolled.test.ts` runs it with the page's database, whose rows the
  test writes beside the server (`e2e/enrolled.ts`): each is served or
  refused from the next request on.
- `e2e/list-budgets.test.ts` asks real workers which budgets a key opens,
  with keys it makes and revokes in the server's own session.
- `e2e/page-*.test.ts` run it with the page on (`e2e/page.ts`), and use the
  page with a played browser (`e2e/browser.ts`), whose cookies and headers
  are a real one's. The server is `localhost` and the provider `127.0.0.1`:
  two sites to a browser.
- `e2e/page-passkeys.test.ts` runs it with passkeys and no provider, in a real
  Chrome (`harness/chrome.ts`, headless, with a profile of its own) that has a
  virtual device for passkeys (`e2e/passkey-browser.ts`), and over HTTPS
  (`harness/https-front.ts`). It needs Chrome: `CHROME` is its path, if it
  isn't found.
- `e2e/mcp-oidc-*.test.ts` run it in the `oidc` mode (`e2e/oidc.ts`).
  With Dex and with Keycloak (`harness/oidc-providers.ts`, their images
  pinned by digest) people sign in as they would: the SDK's client is
  given only the server's address, and `e2e/sign-in.ts` plays the browser
  at the provider's form. `mcp-oidc-refused.test.ts` has a provider of its
  own, to sign what a real one wouldn't. What these files start goes
  through `harness/cleanup.ts`, which stops it even if the hook that was
  starting it timed out: Testcontainers' reaper, shared by the whole
  machine, may not.
- `e2e/mcp-*.test.ts` run the compiled server as a child process and
  drive it with the MCP SDK's own client over its stdio
  (`e2e/mcp.ts`): configuration in its environment, its stderr kept to
  check the log, and its stdout read raw, so every line is checked to
  be a JSON-RPC message (the SDK's own stdio transport skips a line
  that isn't JSON). Each server is its own process, so one file can
  start several. They get 60 seconds to open the budget, not the
  default 12, so that a busy machine doesn't turn another outcome into
  `timeout`. `mcp-stop.test.ts` stops servers mid-read (signals,
  SIGKILL, of the server, its worker, or both; a worker stuck with
  SIGSTOP) with their own `TMPDIR` to watch the budget's copy; it
  finds a server's worker with `pgrep -P`.
  `mcp-start-check.test.ts` runs the startup check against the real
  server: a wrong key, sync id or encryption password, an unreachable
  or silent server, and a stub answering 429 as Actual's rate limit
  does, each an exit at start with one log line naming the variable;
  and a signal during the check. The stop tests look again 1.5 seconds
  after the exit, to show nothing made the copy again.

## The image

`pnpm test:image` runs `test/image/` (Vitest project `image`) against
the container image named by `IMAGE`, with the same seeded Actual. It
isn't part of `pnpm test`, as the image has to be built first:

```sh
docker build -t actual-budget-mcp:dev .
IMAGE=actual-budget-mcp:dev pnpm test:image
```

It tests what only the image can get wrong, run as
[docs/container.md](../docs/container.md) says to:
its user, what is in it, its health check, the mounted files, the
`token` command inside it, the page where people enroll (served, not signed
in to), the `oauth` mode up to where it needs a provider, a stop during a read. The container reaches
Actual by its address on Docker's bridge network, not through the
forwarder, which listens on this machine only. The read that gets
stopped is held by pausing Actual's container, so nothing else can use
that Actual meanwhile: the project is one file.

## The npm package

`pnpm test:package` runs `test/package/` (Vitest project `package`)
against the packed tarball named by `PACKAGE`. It isn't part of
`pnpm test` either, as the package has to be packed first:

```sh
pnpm build && pnpm pack --out package.tgz
PACKAGE=package.tgz pnpm test:package
```

It tests what only the package can get wrong: what is in the tarball, that
its command runs by itself, the refusal on another Node, and that it serves
over stdio with nothing but MCP on stdout, installed with npm and run with
`npx` by its name. It also starts the `oauth` mode, up to where it needs a
provider: nothing else loads `oidc-provider`.

- **No Docker,** so that it runs wherever the package does:
  `actual-from-npm.ts` runs Actual's server from its own npm package, at the
  version the harness pins, and the seeding is the end-to-end tests'
  (`setupWith` in `global-setup.ts`).
- **npm is never yours.** `npm.ts` runs the npm that comes with this Node,
  with a home, a configuration and a cache of its own.
- **`OLDER_NODE`,** the path of a Node before 26, adds the test that a real
  one is refused. CI sets it; without it, that is only simulated.
- **`registry.ts`** is a registry that has only this package, so that `npx`
  finds it by name before it is on npm. The dependencies come from npm,
  so the test needs the network.

## The archive for Homebrew

`pnpm test:archive` runs `test/archive/` (Vitest project `archive`) against the
archive named by `ARCHIVE`, unpacked. It has to be made first:

```sh
pnpm build && node scripts/archive.ts archive.tar.gz
ARCHIVE=archive.tar.gz pnpm test:archive
```

It tests what only the archive can get wrong: what is in it, and that nothing
the server loads was left out (`scripts/archive-files.ts` chooses), in the
`oauth` mode either. Like the
package's test it needs no Docker, and runs Actual from npm.

**The formula isn't tested here,** as that takes Homebrew. After changing
`scripts/formula.sh`, try it in a container of `ghcr.io/homebrew/brew` (Docker
Hub's `homebrew/brew` is an old one). Put what it prints in a tap made with `brew
tap-new`, with a `file://` address and the checksum of an archive made here. Then
`brew install`, `brew test`, `brew style` and `brew audit --strict` it.

## Actual runs as in production

Vitest sets `NODE_ENV=test`, and Actual's library branches on it: under
`test` it skips metadata writes, the spreadsheet cache and backups,
leaves syncing off after a load, and syncs on a different schedule. A
deployment doesn't run it that way, so the e2e project runs with
`NODE_ENV=production`: the project's `env` for the test files, and the
global setup for the seeding (`vitest.config.ts`, `global-setup.ts`). A
test asserts it.

## Notes

- Seeding writes to the budget, so `test/` imports `@actual-app/api`
  directly; the lint rule that forbids it covers `src/` only.
- The server rate-limits failed password logins (5 per 15 minutes).
  The suite makes none (an unknown API key is not a login), so watch
  mode can rerun it freely.
- `readStoredBudget` uses `docker exec`, so the Docker CLI must be on
  the PATH (it is on GitHub's runners).
