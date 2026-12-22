# 0020. People who enroll themselves are rows in SQLite, through `node:sqlite`

Date: 2026-12-22
Status: accepted by default, with the user away; the choices to confirm are
listed on #21. Not built yet: [the plan](../plans/self-service.md)

## Context

On the self-service page the server itself writes who it serves. The
principals file can't hold that: a person writes it by hand, it is mounted
read-only, and it is read once. The store is SQLite. Two libraries reach
it from Node 26:

- **`node:sqlite`,** in Node. In 26.15.1 its
  [documentation](https://nodejs.org/docs/latest-v26.x/api/sqlite.html)
  says "Stability: 1.2 - Release candidate": no more breaking changes are
  expected, but they
  [may still occur](https://nodejs.org/api/documentation.html#stability-index).
  26.11 renamed its class `DatabaseSync` to `Database` and kept the old
  name as an alias
  ([DEP0210](https://nodejs.org/docs/latest-v26.x/api/deprecations.html),
  documentation only).
- **`better-sqlite3`,** which `@actual-app/api` 26.12.0 depends on
  (`^13.0.3`, 13.2.0 in the lockfile). Stable, and a native addon.

## Decision

- **`node:sqlite`.** The main process, which reads everyone's requests,
  loads no native addon for it, and there is no second dependency to keep
  at the version that Actual's library picks. The tests already read
  budgets with it.
- **One module imports it,** `src/enrollment/database.ts`, and a lint rule
  keeps it so. The rest knows an interface of plain data. Changing the
  library is a change to that module.
- **By the name `DatabaseSync`,** which all of Node 26 has; `Database`
  would raise the floor to 26.11.
- **One row per person,** in a `STRICT` table. The columns are in the plan.
  `PRAGMA user_version` is the schema's version: an older one is migrated in
  a transaction at start, a newer one refuses to start.
- **Written plainly:** a rollback journal, not WAL, so that at rest there is
  one file; `secure_delete` on, so that a removed row's bytes are
  overwritten; `synchronous` full. The file is made with mode 0600.
- **One server per database.** Sessions and the sources of budgets are in
  one process's memory (0022), so a second server would not hear of a
  change. The server keeps an exclusive transaction open on a second, empty
  SQLite file beside the database (`<database>.lock`), and refuses to start if
  another has it. The system frees that lock however a process ends, so a
  killed server leaves nothing to clean up; the database itself stays free
  for the backup command to read.
- **Read at each request,** by an indexed lookup, as the tokens file is
  (0011). Nothing kept can be out of date. A database that can't be read is a
  503 for people who aren't in the file, never a pass.

## Alternatives

- **`better-sqlite3`.** Its stability is the better promise, and it would do.
  But it must be declared as our own dependency, matched by hand to the
  library's, or two native copies are shipped. If `node:sqlite` breaks in a
  Node update, the store's tests fail in that update's pull request, since
  the image pins Node exactly (0008), and this is where to go.
- **A JSON file rewritten whole,** like the tokens file. Every change would
  rewrite everybody's keys.
- **A database server.** Another thing to run, for a few rows.

## Consequences

- Each call blocks the main process while it runs. They are lookups of one
  row; nothing in a request scans the table but the admin view.
- Node 26.15.1 prints an `ExperimentalWarning` as text on stderr when the
  module loads, among the log's JSON lines. So it is loaded only when the page
  is on, and the image starts Node with
  `--disable-warning=ExperimentalWarning`. Run from source, the line is there
  once, and harmless.
- SQLite says nothing about who reads the file: that is
  [0021](0021-keys-at-rest-are-sealed.md).
- The database must be on a local disk: SQLite's locks can't be trusted on
  many network file systems ([its documentation](https://www.sqlite.org/faq.html#q5)).
- Someone running from source on an early Node 26 has that version's
  `node:sqlite`. CI tests the pinned one only.
