# 0003. The Node floor is 22.14, the first with Node-API 10

Date: 2026-12-21
Status: superseded by [0008](0008-one-node-line.md)

Supersedes the floor of [0002](0002-supported-node-versions.md)
(22.12); the rest of 0002 stands.

## Context

Phase 1 brings `@actual-app/api` 26.12.0, which depends on
`better-sqlite3` `^13.0.3`; the lockfile resolves 13.2.0. Its
`binding.gyp` builds with `NAPI_VERSION=10`, and its prebuilt binaries
need Node-API 10, which Node added in 22.14.0. Its `engines` says only
`>=22`.

Checked on 2026-12-21, opening an in-memory database with
`better-sqlite3` 13.2.0's prebuilt binary:

| Node | macOS arm64 | Linux arm64 | Linux amd64 |
| --- | --- | --- | --- |
| 22.12.0 (Node-API 9) | segfault | segfault | segfault |
| 22.13.0 (Node-API 9) | segfault | | |
| 22.14.0 (Node-API 10) | works | works | works |
| 22.15 to 22.24, 24.14 | works | | |

The whole suite, end-to-end included, passes on 22.14.0 and 24. On
22.12 the process dies with no error message, the first time Actual's
library opens a budget.

## Decision

- Supported: Node 22.14 or later on the 22 line, and the 24 and 26
  lines. `package.json`:
  `"engines": { "node": "^22.14.0 || ^24.0.0 || ^26.0.0" }`.
- CI runs 22.14 (the floor), 24 and 26.
- The floor now comes from what runs in production, not from the dev
  tools. When a dependency's native code needs a newer Node, the floor
  moves with a record like this one, tested on the new floor first.

## Alternatives

- **Keep 22.12 and pin an older `better-sqlite3`** through a pnpm
  override: runs Actual's library on a driver version its release
  didn't resolve to, to support a Node release that is two years old.
- **Raise the floor to 22.22**, which Testcontainers 12.1 and later
  ask for (`engines >=22.22`; its `undici` 8 asks `>=22.19`): more than
  production needs. The harness uses Testcontainers 11.14.0 instead,
  whose `undici` 7 asks `>=20.18.1`.

## Consequences

- People on 22.12 or 22.13 must upgrade on the 22 line; the npm
  package's `engines` says so before anything crashes.
- Moving to Testcontainers 12 means a floor of 22.22: a new record.
- Each `@actual-app/api` upgrade can move `better-sqlite3`, and so the
  Node-API it needs. The suite on the floor in CI is what catches it.
