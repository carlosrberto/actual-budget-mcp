# actual

The Actual adapter: the only code that touches `@actual-app/api`. Opens
a budget with one person's credential, runs a read, closes. A change in
a new Actual release lands here and nowhere else.

## The interface

`types.ts` is all the rest of the server knows: plain data, so that
phase 4 can put a worker process behind the same interface.

- `BudgetSource`: one person's budget, bound to their connection
  (server URL, credential, sync id). `open()` downloads the budget and
  returns a reader.
- `BudgetReader`: `accounts()`, `transactions(range)`, `close()`. Reads
  only. Amounts are integer cents; splits come as their children.
- `ActualError`: every failure, with a `code` and a fixed message.
  Nothing Actual's library says is passed on except a short code, so no
  URL, path or credential reaches a log through an error.

`local.ts` implements it in the current process with
`createLocalBudgetSource(connection)`. Actual's library keeps one
server, one token and one open budget per process, so a process gets
one connection for its whole life: a second call throws
`process-claimed`, and one source has at most one reader open.

## Credentials

- `api-key`: an Actual server API key (new in Actual 26.12), made
  while signed in as the person. The server scopes it to
  the budgets chosen when it was made, and checks that scope on every
  sync request. Passed to the library as its `sessionToken`; closing
  does not revoke it.
- `password`: the server password. Each open signs in, each close signs
  out (which ends that server session).

## Versions

`@actual-app/api` and the `actualbudget/actual-server` image move
together; the end-to-end harness refuses to run if they differ.

| `@actual-app/api` | `actualbudget/actual-server` | checked |
| --- | --- | --- |
| 26.12.0 | 26.12.0 (`sha256:8d54b667…3316`) | 2026-12-21 |

The full digest is in `test/harness/actual-server.ts`. What was read in
each one's source is said in comments where it is relied on:
`local.ts` and `errors.ts` here, `test/harness/` and `test/seed/`.
