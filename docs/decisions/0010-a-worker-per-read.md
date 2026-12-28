# 0010. A worker per read, and a person's reads take turns in the main process

Date: 2026-12-21
Status: accepted

Refines [0007](0007-a-worker-per-person.md), which kept a person's
worker between reads and stopped it when idle, and
[0009](0009-no-free-text-from-the-library.md), which made the adapter
wait for the writes it starts.
Refined by [0036](0036-several-budgets-through-one-connection.md): the line
is shared by all of a person's budgets.

## Context

0009 settles the writes the adapter starts and doesn't await. Actual's
library starts one more that no caller can reach. Read in
`@actual-app/api` 26.12.0 (`dist/index.js`):

- A sync applies the messages it receives in `_applyMessages`. For a
  message of dataset `prefs` it calls
  `savePrefs(prefsToSet, { avoidSync: true })` without awaiting it,
  and writes the copy's `metadata.json` through `atomicWriteFile`,
  with the 20 retries 0009 describes.
- `savePrefs` turns only `budgetName` into a sync message, so the one
  such message is a rename. Every download of a budget renamed since
  its last upload receives it.

The promise isn't returned to anyone, so the adapter can't add it to
its set. A copy removed while that write runs fails it: the library
prints the path, and an unhandled rejection follows, which a worker
treats as a crash (it exits 1, as it should for anything unknown). The
review of phase 4 reproduced it 1 run in 5 with a budget renamed
through a normal sync.

No other sign says the copy is quiet. The library has no queue of its
own writes to wait on. A wait on the copy's files (no temporary
`*.tmp` beside `metadata.json`) misses a write that hasn't begun yet,
and a wait long enough for every retry is about 7 s on every close.

## Decision

- **A worker serves one read, then ends.** The source starts a worker
  for each `open` (`src/principals/worker-source.ts`). On `close` the
  worker answers, then removes the copy and exits in one synchronous
  tick (`finish` in `src/principals/worker-loop.ts`, `exitNow` in
  `src/worker.ts`). No code of the library runs after the copy is
  gone, so nothing under way, awaited or not, can fail against it or
  print. A second `open` in a worker is refused (`already-open`), so
  nothing a read left under way can reach the next one.
- **The process's handlers stay as they were.** An unhandled
  rejection or uncaught exception in a worker still exits it with code
  1: the library's write can no longer cause one, and anything else is
  unknown and fails closed.
- **The idle stop is gone,** and with it `ACTUAL_WORKER_IDLE_SECONDS`:
  a worker lives as long as its read.
- **One read at a time per person is the source's job.** The source
  queues every `open` behind the reader before it, whichever access
  asked, so two requests for one person never open two copies at once.
  A wait longer than `ACTUAL_READ_TIMEOUT_SECONDS` fails with
  `timeout`. `BudgetAccess` (`src/tools/`) only opens, lends and
  closes. This is the seam phase 5's concurrent requests use.
- `test/e2e/workers-late-write.test.ts` proves it on a real worker:
  user A's seed budget is renamed after its upload, and a hook loaded
  into the worker (`test/harness/slow-rename-write.mjs`) holds the
  library's write of the new name for 1.5 s. Under 0007's lifetime the
  write fails after the copy is gone. Now it never resumes.

## Alternatives

- **Catch the library's rejection in the worker** (an
  `unhandledRejection` handler that ignores it). It hides every other
  unknown failure too, and the write still prints its path while
  retrying.
- **Wait for the copy to be quiet before removing it:** watch for
  temporary files, or wait out the retries. The first misses a write
  not yet begun, and the second costs every close about 7 s.
- **Remove the copy later, from the main process's sweep.** The
  decrypted copy would outlive its read, against 0007.
- **Keep one worker per person and swap the library's `fs`.** It
  patches library internals, which can change in any release.

## Consequences

- Each read starts a Node process and loads the library: about 140 ms
  from `fork` to `ready` (0007), next to the budget download every
  read already does. The startup check is a read too, so its worker
  ends before the first question.
- A worker's lifetime is the read's, so a crash, a hang or a kill
  affects one read, and the next read starts clean. The sweep after
  every exit (0007) still removes a killed worker's copy.
- 0007's consequence that a worker shares the main process's stderr
  no longer holds since 0009. Its "idle stop" and "kept between reads"
  wording is replaced by this record.
- A worker's stderr is counted for its whole life and logged once, at
  its exit (`worker-output`), so the log gains at most one such line
  per read.
- Opening a budget still never writes to it (0004):
  `test/e2e/no-upload.test.ts` reads user A's budget, whose file on the
  server says it was last uploaded in 2001. It shows that no upload,
  rename, reset or delete reaches the server. The library's
  `possiblyUpload` can't fire after a download, which sets
  `lastUploaded` to today.
