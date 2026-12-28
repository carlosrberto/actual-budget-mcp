# log

The server's log: JSON lines on stderr (stdout is MCP over stdio).
An entry has typed fields only (level, an event from a fixed union,
the principal's id, the budget's, tool, outcome, code, duration, a count, the ids a
change touched and the ones it replaced, a fixed message), so there is no field for a tool's
arguments, its answer, a token or an Actual credential. The log is
passed in to the code that writes it (`Log`), never imported as a
singleton; tests hand in their own.

In production the lines go to stderr synchronously (`stderr.ts`): the
server exits right after its last line, and an exit must neither cut
that line (a pipe is written asynchronously on macOS) nor wait for it
while Actual's library runs on.

Over HTTP anyone can cause a line, so a pipe nobody reads must not stop
the server: there the lines go through `deferred.ts`, which never waits.
What doesn't fit waits in memory, up to a limit, then is dropped and
counted (`"event":"log"`), and is flushed, waiting a second at most,
before the exit.

`withPrincipal(log, id)` names the person on every entry: main.ts hands
the MCP server and each worker source such a log. `withBudget(log, id)` does
the same for the budget, by an id that says nothing of its name.
