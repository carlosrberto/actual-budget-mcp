# 0008. One supported Node line: 26

Date: 2026-12-21
Status: accepted

Supersedes [0002](0002-supported-node-versions.md) and
[0003](0003-node-floor-22-14.md).

## Context

0002 supported every LTS line from 22 and ran CI on each: 22.14, 24
and 26. The cost was three CI jobs per push, a floor to track (0003:
Actual's SQLite driver needs Node-API 10, so 22.12 and 22.13 crash
silently), and a matrix to extend as lines come and go.

What it bought is small:

- The server's main form is a Docker image, and the image fixes the
  Node it runs: nobody chooses it.
- Running it locally, for stdio, means building it from this repo, and
  a Node version manager installs any line beside the system's in one
  command. The README's setup records the full path of the Node it ran
  with, so Claude Code runs that one wherever it starts.
- `@actual-app/api` 26.12.0 asks only for Node 22 or later, so one line
  loses nothing on Actual's side.

On 2026-12-21, Node 26 (Lithium) was the Active LTS line, from
2026-10-28, maintained until 2029-04-30; 24 had been in maintenance
since 2026-10-20 (nodejs/Release `schedule.json`).

## Decision

- One supported line, the Active LTS one: **Node 26**.
  `package.json`'s `engines` is `^26.0.0`, and the server's startup
  check refuses anything else, saying so.
- The repo names the line in `.node-version` (fnm, mise, nodenv and
  similar) and pins it in `package.json` for Volta, so `node` in this
  folder is the supported one. (Since #39: mise reads `mise.toml`,
  which pins the same versions; it reads `.node-version` only when told
  to.)
- CI runs one job, on the Node `.node-version` names. (Since
  [0013](0013-releases-and-the-image.md): on the exact Node that
  `package.json` pins for Volta, which is the image's.)
- The Docker image (phase 6) is based on `node:26-slim`.
- When a new line becomes Active LTS, moving to it is one change:
  `.node-version`, `engines`, the Volta pin, `@types/node`, the base
  image, and the version check's test, together. (Since #39: `mise.toml`
  too.)

## Consequences

- Someone with only another Node installed must install 26 to run it
  locally. The refusal says what's needed, and the README says how.
- A problem specific to another Node line is no longer caught, and no
  longer ours: that line isn't supported.
- The README's earlier setup recorded whatever Node ran it; under
  another line, the server now refuses to start until step 4 is run
  again with Node 26.
