# 0009. No free text from Actual's library reaches the log, and no write outlives a copy

Date: 2026-12-21
Status: accepted

Refines [0007](0007-a-worker-per-person.md), which gave a worker the
main process's stderr.
Refined by [0010](0010-a-worker-per-read.md): the library's own
unawaited write, which no caller can wait for, ends with the worker.

## Context

CI failed on Node 22.14 and 26, under load, in the stop tests: a line
of the server's stderr was not JSON. It was Actual's library's own
error, as plain text, naming the copy's path and the local budget id:
`Failed to write to …/metadata.json. Attempted 1 times. Something is
locking the file …`. Read in `@actual-app/api` 26.12.0
(`dist/index.js`):

- `savePrefs` writes the copy's `metadata.json` through
  `atomicWriteFile`: a temporary file beside it, then a rename. On a
  failure it logs that error with the path, and retries 20 times (100
  to 500 ms apart), logging each time.
- The adapter's `save-prefs` of `lastScheduleRun`, sent from the sync's
  `start` event (0004), is not awaited by the download.
- `close-budget` waits for the handlers still running
  (`flushRunningMethods`) only when `runHandler` is given
  `name: "close-budget"`. The API's `lib.send` passes no name, so the
  adapter's `close-budget` doesn't wait.
- The library's `logger.warn` and `logger.error` call `console.warn`
  and `console.error` whatever `verbose` is.

So a close could remove the copy while that write was still under way.
The write then failed against a missing directory and printed its path,
in free text, on the stderr the log uses.

## Decision

- **The adapter waits for its own writes.** Every write it starts
  without awaiting goes in a set. The set is settled after the
  download, and again before `close-budget` and the copy's removal, on
  a failed open too (`src/actual/local.ts`, `settle`).
  `test/e2e/late-write.test.ts` slows that one write by 1.5 s: without
  both waits it is still under way at close, and the test fails.
- **A worker's stderr is piped to the main process, and its text is
  dropped.** `fork.ts` drains the pipe and reports only how many lines
  came. The worker's source logs a `worker` event with code
  `worker-output` and that count, never the text. Whatever writes
  there (the library's console, Node's own warnings, native code), the
  log stays one JSON object per line, with typed fields only.

## Alternatives

- **Replace `console.warn` and `console.error` in the worker** and send
  a category over IPC. That misses anything that writes to the file
  descriptor directly, and a category would be a guess at the text.
- **Keep a known, safe category of the text**, such as "file lock". It
  means matching the library's wording, which can change in any
  release, for no use to the person reading the log.
- **Ask `close-budget` by name**, through the library's internal
  handler path, so it flushes running methods. That relies on an
  undocumented route, and it waits for every handler, not just this
  module's.

## Consequences

- When the library warns, the log says only that a worker wrote that
  many lines. To see the text, run the adapter by hand. That is the
  price of never logging a path or an id.
- The main process's stderr belongs to the main process alone. A
  client waiting for it to close no longer waits for a worker, which
  0007's Consequences said it did.
- A new write the adapter starts without awaiting must go in the same
  set. `late-write.test.ts` covers the one there is.
