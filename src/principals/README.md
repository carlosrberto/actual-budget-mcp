# principals

Who may be served, and a worker process per person
([decision 0007](../../docs/decisions/0007-a-worker-per-person.md)).
Knows nothing of MCP or auth; never loads Actual's library.

- `map.ts`: the principal map, plain data. Per person an id, the Actual
  server URL, the sync id, and the credential as a `SecretRef`: a file
  the worker reads (the principals file), or the value itself in the
  one-person form only. `principalsFromFile` refuses the whole file
  when anything is wrong (empty, malformed, an unknown field, two
  entries with one id), naming the entry and field, never a value.
  `resolvePrincipal` refuses an id that matches no one or more than
  one, whatever built the map.
- `pool.ts`: one source per principal, made on first use and kept;
  refusals come before anything is made. `stop` ends them all.
- `worker-source.ts`: one person's `BudgetSource` over their worker,
  so `BudgetAccess` and the tools don't change. Starts the worker on
  first use and again after it ended; kills one that doesn't answer a
  request in time; stops one left idle; sweeps dead workers' copies
  after every exit, before failing what waited on it. The IPC channel
  holds the main process open only while a request waits.
- `protocol.ts`: the IPC messages, checked on arrival on both sides.
  An error crosses as `ActualError`'s parts, never as text.
- `worker-loop.ts`: what a worker does with its messages, over what it
  is given (send, read a file, make the source): tested with fakes.
- `fork.ts`: the only code that touches `child_process`: forks
  `src/worker.ts` with an environment free of `ACTUAL_` variables,
  stdout ignored, and stderr piped here and reduced to a count of lines
  (decision 0009): the source logs it as `worker-output`, never the
  text.

`src/worker.ts`, the worker's entry, wires the loop to the adapter and
owns the worker's exits: on `SIGTERM`, `SIGINT`, a crash or its parent
going away (`disconnect`), it removes the copy and exits in one tick.
