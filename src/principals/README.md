# principals

Who may be served, and a worker process per person and per read
([decisions 0007](../../docs/decisions/0007-a-worker-per-person.md)
and [0010](../../docs/decisions/0010-a-worker-per-read.md)).
Knows nothing of MCP or auth; never loads Actual's library.

- `map.ts`: the principal map, plain data. Per person an id and their
  budgets, one or several; per budget its name, the Actual
  server URL, the sync id, and the credential as a `SecretRef`: a file
  the worker reads (the principals file), or the value itself in the
  one-person form only. `principalsFromFile` refuses the whole file
  when anything is wrong (empty, malformed, an unknown field, two
  entries with one id), naming the entry and field, never a value.
  `resolvePrincipal` refuses an id that matches no one or more than
  one, whatever built the map. `writes` says whether a budget
  may be changed, off unless the entry says so.
- `budget-names.ts`: what may be a budget's name, when two are too alike,
  the id the log has instead, and whether a list of budgets can be told apart
  ([decision 0036](../../docs/decisions/0036-several-budgets-through-one-connection.md)).
- `directory.ts`: who may be served, asked at each request
  ([decision 0025](../../docs/decisions/0025-the-file-and-the-database-together.md)):
  by identity or by id, one answer over several lists of people. Two
  matches are a refusal wherever they are, and a list that can't be read
  is never "nobody". `fileList` makes the principal map one of the lists.
  A person comes with their budgets, each with a stamp, another whenever
  what a worker is started with is another, and its worker's spec as a
  function.
- `pool.ts`: one source per budget of a person and stamp, made on first use
  and kept; refusals come before anything is made, and stop the sources the
  person had. A budget taken away or changed has its source stopped, and
  the person's others go on. A source that replaces another starts no worker
  until the other's are gone. `drop` ends one person's, `refresh` asks for
  them again at once and stops only what went or changed, `stop` ends all of
  them.
- `worker-source.ts`: one budget's `BudgetSource` over workers, so
  `BudgetAccess` and the tools don't change. Queues the person's
  opens, whoever asks, in the line it is given (`turns.ts`), which all of
  their budgets share; starts a worker per open, which
  the reader's close or the open's failure ends, the turn passing on
  only once that worker is gone; kills one that
  doesn't start or answer in time; sweeps dead workers' copies after
  every exit, before failing what waited on it. The IPC channel holds
  the main process open only while a worker starts, answers or ends.
  `openToEdit` is the same for a change
  ([decision 0019](../../docs/decisions/0019-writes-are-off-and-one-at-a-time.md)):
  refused before any worker when writes are off, and its worker is the
  only one told `writes`. A change cut short is `write-unconfirmed`.
- `budget-lister.ts`: asks which budgets a key opens, for the page where
  people enroll, in a worker that does only that: the key is nobody's yet,
  so no person's source is involved.
- `turns.ts`: one person's line of reads, plain logic over timers:
  one holds the turn; only the head of the line is timed, against that
  holder (`timeout`); a full line refuses at once (`busy`).
- `protocol.ts`: the IPC messages, checked on arrival on both sides.
  An error crosses as `ActualError`'s parts, never as text. A new read is
  a line in `READ_ARGS`; a change brings its own check, from
  `src/actual/change-kinds/`.
- `worker-loop.ts`: what a worker does with its messages, over what it
  is given (send, finish, read a file, make the source): one open,
  then, on close, the answer and `finish`. Tested with fakes.
- `fork.ts`: the only code that touches `child_process`: forks
  `src/worker.ts` with an environment free of `ACTUAL_` variables,
  stdout ignored, and stderr piped here and reduced to a count of lines
  (decision 0009): the source logs it as `worker-output`, never the
  text.

`src/worker.ts`, the worker's entry, wires the loop to the adapter and
owns the worker's exits: when its read is closed, on `SIGTERM`,
`SIGINT` or `SIGHUP`, on a crash or its parent going away
(`disconnect`), it removes the copy and exits in one tick.
