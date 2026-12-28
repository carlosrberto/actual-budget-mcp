# 0007. A worker process per person, which reads its own credential

Date: 2026-12-21
Status: accepted

Refines [0001](0001-typescript-on-node.md), which chose
`child_process.fork` with IPC for a worker per person.
Refined by [0009](0009-no-free-text-from-the-library.md): a worker's
stderr is piped and its text never logged.
Refined by [0010](0010-a-worker-per-read.md): a worker per read, not
kept between reads nor stopped when idle; a person's reads take turns
in the main process.
Refined by [0036](0036-several-budgets-through-one-connection.md): a person
may have several budgets, each with a source and a credential of its own.

## Context

The first invariant: a person's Actual credential is used only for
that person's requests and never shares process state with another
person's. Two facts shape how to hold it:

- Actual's library keeps one server, one token and one open budget per
  process, in module state (`@actual-app/api` 26.12.0, `init`); the
  adapter already refuses a second connection in a process
  (`process-claimed`). A process can serve one person, ever.
- An open budget is a decrypted copy of that person's whole budget on
  disk, with the token Actual writes into it
  ([0004](0004-opening-a-budget-never-writes.md), `copies.ts`).

So whatever process loads the library holds one person's credential,
token and decrypted copy. The question is what the other process, the
one that speaks MCP and later decides who is calling, holds.

Read for this, in Node 22 and 24's `child_process` docs and checked by
running it on 24.14: `fork` gives the child an IPC channel; messages
are serialized (JSON by default) over a socket pair private to the two
processes; `subprocess.channel.unref()` lets the parent exit while the
child lives, and the child then gets `disconnect`; by the time the
parent sees `exit`, the child is reaped (`kill(pid, 0)` fails with
`ESRCH`), which the copy sweep relies on.

## Decision

- **The main process never loads Actual's library.** It speaks MCP,
  reads the configuration, holds the principal map and the workers'
  handles. A test walks `src/main.ts`'s imports and fails if
  `@actual-app/api` is reachable.
- **One worker process per principal**, forked from `src/worker.ts`,
  started on first use. It is the only process that loads the library,
  holds the person's key and opens their copy. It answers reads over
  IPC: plain data both ways, an error as its code, Actual's code and
  the adapter's fixed reason, never an exception's text.
- **A worker reads its own credential, from files.** In the principals
  file each person's API key and encryption password are *paths*
  (`apiKeyFile`, `encryptionPasswordFile`); the worker is sent the
  paths and reads the files itself, at each start. The main process
  checks that each path is a file (`stat`), never reads it, and the
  file has no field that could hold a secret: one is refused. So in a
  deployment for several people, no person's credential is ever in the
  main process, nor in a worker's arguments or environment.
- **The one-person form is the exception, and stays one person.**
  Phase 3's variables (`ACTUAL_API_KEY`, `ACTUAL_ENCRYPTION_PASSWORD`)
  arrive in the main process's environment from the client, so the
  main process has them whatever it does. It removes them from its
  environment once read, keeps them in one closure, and sends them in
  the worker's start message over IPC (not argv, which `ps` shows to
  every user, nor the environment, which the worker's own children
  would inherit). It keeps them to start the worker again after an
  idle stop or a crash. This form can't name a second person, and it
  refuses to start if a principals file is also set, so the main
  process holds at most one person's credential, and only that
  person's worker gets it.
- **Workers are environment-clean.** A worker's environment is the main
  process's without any `ACTUAL_` variable, and its stdout is ignored
  (stdout is the MCP channel); its stderr is the main process's.
- **Each failure stays in one worker.** The source over a worker
  (`src/principals/worker-source.ts`) fails that person's request and
  starts a fresh worker on next use when the worker crashes, exits or
  doesn't answer a request within the read timeout (then it is killed
  with `SIGKILL`). An idle worker is stopped. After every worker exit
  the main process sweeps copies whose owner is gone, before the
  failed request is answered, so a killed worker's decrypted copy
  doesn't outlive it. A worker whose parent goes away (`disconnect`)
  removes its copy and exits; on `SIGTERM` or `SIGINT` it does the same
  in one tick, as phase 3's main process did.

## Alternatives

- **The main process reads the secret files and sends the contents.**
  Simpler for the worker, but then every person's credential passes
  through, and stays in the heap of, the one process that serves all
  of them: the shape the invariant forbids.
- **Credentials in the worker's environment or arguments.** The
  arguments are visible to every user on the machine; the environment
  is inherited by anything the worker or the library spawns, and stays
  in the process's environment block.
- **Inline secrets in the principals file.** One file to manage, but
  the main process would parse every person's credential to read it.
- **Worker threads.** Rejected in 0001: one process's memory.
- **A different OS user per worker.** Real separation from the main
  process, which can read the same files today; it needs root or a
  setuid helper to start, and doesn't fit the stdio form or a
  container. Left for later, if a deployment needs it.
- **Keep a worker forever.** Fewer starts, but a crashed library or a
  hung download would take that person's service down until restart,
  and idle memory grows with people.

## Consequences

- The file form fits Docker and Compose secrets (`/run/secrets/…`) and
  systemd credentials without change. Rotating a key is replacing the
  file: the next worker start reads it.
- Each idle stop costs a fresh worker on the next question: a Node
  start and the library's load, about 140 ms from `fork` to `ready`
  (five runs, macOS arm64, Node 24.14), next to a budget download that
  already happens on every read.
- A worker shares the main process's stderr, so a client that waits
  for that pipe to close also waits for the workers: they exit with the
  main process (`disconnect`), except a stuck one, which the main
  process's own stop kills.
- The main process and the workers run as one OS user, so a process
  that is compromised as that user can read any person's files. The
  isolation is between process states, against this server's own bugs,
  not against the host.
- A worker that hangs with its event loop blocked can't see its parent
  die: if the main process is killed with `SIGKILL` at that moment, the
  worker lives on, and its copy with it, until it is killed. Every
  other exit of either process removes the copy, or the next start's
  sweep does.
- HTTP (phase 5) adds auth modes in front of the same pool: the pool
  already refuses an unknown or ambiguous principal before it makes a
  worker, and `ACTUAL_PRINCIPAL` is then the stdio mode's choice only.
