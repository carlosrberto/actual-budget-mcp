# 0002. Supported Node: the LTS lines from 22.12, each one tested

Date: 2026-12-21
Status: superseded by [0008](0008-one-node-line.md)
Floor superseded by [0003](0003-node-floor-22-14.md): 22.14, not 22.12.

Refines [0001](0001-typescript-on-node.md), which said "Node LTS (22
or newer)".

## Context

"22 or newer" claims every later Node, including odd-numbered
releases and LTS lines nothing tests. Two things make that costly:

- Vitest 5.1.2's `engines` is `^22.12.0 || ^24.0.0 || >=26.0.0`: it
  excludes 22.0 to 22.11, 23 and 25.
- Phase 1 brings `better-sqlite3`, a native addon with prebuilt
  binaries per Node ABI. A Node line that CI doesn't run is where it
  would break first.

On 2026-12-21 the LTS lines were 22 (Jod, 22.24.0), 24 (Krypton,
24.24.0) and 26 (Lithium, 26.15.1), from nodejs.org/dist/index.json.

## Decision

- Supported: Node 22.12 or later on the 22 line, and the 24 and 26
  lines. `package.json` says exactly that:
  `"engines": { "node": "^22.12.0 || ^24.0.0 || ^26.0.0" }`.
- CI runs every supported line: 22.12 (the floor itself), 24 and 26.
  A line is added to `engines` and to the CI matrix in the same
  commit, and dropped from both when it reaches end of life.
- The 22.12 floor comes from the dev tools (Vitest, Vite), not from
  what runs in production. One floor for both keeps it simple; a
  person running the server needs no older Node than a contributor.

## Alternatives

- **`>=22.12.0`**: promises 23, 25 and future lines that nothing
  tests, and that Vitest itself refuses.
- **Only the image's Node (24):** simpler, but the npm package for
  stdio runs on whatever Node a person has.

## Consequences

- A new LTS line is a deliberate change: a line in `engines`, a line
  in CI, and a green run, before anyone is told it works.
- 0001 still names Node 24 for the image. Whether the image moves to
  26 is decided when the image is built.
