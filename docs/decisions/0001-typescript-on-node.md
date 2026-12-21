# 0001. TypeScript on Node, with the official MCP SDK

Date: 2026-12-21
Status: accepted
Refined by [0002](0002-supported-node-versions.md), then [0008](0008-one-node-line.md): which Node versions are supported (one line, 26, and a `node:26-slim` image).
Refined by [0006](0006-mcp-sdk-v2.md): the MCP SDK is v2's split packages, not `sdk` 1.x.
Refined by [0012](0012-stateless-http-on-node-http.md): HTTP is `node:http` with the SDK's adapter, not Express.

## Context

Actual Budget has no REST API. A budget is a SQLite file synced
between clients, and the supported way to read one from outside is
Actual's own JS library, `@actual-app/api` (26.12.0 at the time:
`engines.node >= 22`, depending on `better-sqlite3`, a native Node
addon). Whatever else the server is written in, it must run that
library.

The library keeps one open budget per process (global state), which
fits the plan's design of one worker process per person.

## Decision

| piece | choice |
| --- | --- |
| language, runtime | TypeScript, strict, ESM, on Node LTS (22 or newer; 24 in the image) |
| MCP | `@modelcontextprotocol/sdk` (1.32.x): stdio and Streamable HTTP, and its auth helpers where they fit a resource server |
| HTTP | Express, which the SDK's helpers already use |
| JWT and JWKS | `jose` (already a dependency of the SDK) |
| config and input validation | `zod` (already a dependency of the SDK) |
| a worker per person | `child_process.fork`, with IPC: separate memory, a crash kills one person's worker only |
| tests | Vitest; Testcontainers for a real `actualbudget/actual-server` |
| lint, format | Biome |
| package manager | pnpm |
| packaging | a Docker image on a Debian-based Node image (`node:24-slim`), and an npm package for stdio |
| token store, later | SQLite through `better-sqlite3` or `node:sqlite`, decided when it is built |

Checked from the packages' metadata on 2026-12-21: every package above
supports Node 22 or newer; `better-sqlite3` v13.2.0's release lists no
prebuilt musl (Alpine) binaries, hence a Debian-based image, where it
installs a prebuilt binary instead of compiling.

## Alternatives

- **Bun.** Fast, runs TypeScript directly, has a test runner. But its
  support for `better-sqlite3`, which Actual's library loads, has been
  unreliable for years (oven-sh/bun#4290, still cited as open), and
  the driver can't be swapped inside the library. A runtime quirk there
  would show up as wrong or failed budget reads.
- **Go or another language** calling Actual over a sidecar written in
  JS: two processes and two languages per person, for no gain in what
  matters here.
- **Worker threads** instead of child processes: every person's
  credential would live in one process's memory, which weakens the
  first invariant.
- **ESLint and Prettier:** two tools and more config for what Biome
  does alone.
- **Alpine image:** smaller, but `better-sqlite3` would compile at
  install, needing a toolchain in the build.

## Consequences

- The server's language is the library's, so following Actual releases
  is a version bump plus the end-to-end suite.
- Revisit Bun if it loads `better-sqlite3` reliably, or if Actual's
  library moves to a SQLite driver Bun supports. Revisit the image base
  if `better-sqlite3` publishes musl binaries.
