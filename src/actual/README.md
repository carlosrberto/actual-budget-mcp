# actual

The Actual adapter: the only code that touches `@actual-app/api`. Opens
a budget with one person's credential, runs a read or one change, closes. A change in
a new Actual release lands here and nowhere else.

## The interface

`types.ts` is all the rest of the server knows: plain data, so a
worker process sits behind the same interface (`src/principals/`,
decision 0007). Only a worker loads this adapter's `local.ts`; the
main process imports `errors.ts`, `copies.ts`, `connection.ts`,
`change-kinds/` and the types, none of which loads the library.

- `BudgetSource`: one person's budget, bound to their connection
  (server URL, API key, sync id, encryption password if any). `open()`
  downloads the budget, with every change synced so far, and returns a
  reader.
- `BudgetReader`: `accounts()`, `accountTotals()` (the app's sidebar
  totals, which count split children, not parents), `format()` (how
  the budget writes amounts, from its synced prefs),
  `transactions(range)`, `categoryGroups()`, `deletedCategories()` and
  `deletedCategoryGroups()` (for a repeat of a delete to find), `payees()`,
  `deletedPayees(wanted)` (by id or name, for a repeat of a merge), `rules()` (each in words and in
  parts, in the order they run), `budgetMonths()` and `budgetMonth(month)` (the
  budget page's own cells, for an envelope or a tracking budget),
  `schedules(through)`,
  `automations(asked)` (each category's, and what they would budget),
  `rehearseAutomations(asked)` (what applying them would leave, tried in the
  copy, which then takes nothing more),
  `accountReconciliation(id)` (where an account stands against its bank),
  `close()`. Reads only, from a private local copy, and nothing goes back to the server
  ([decision 0004](../../docs/decisions/0004-opening-a-budget-never-writes.md)).
  Amounts are integer cents. A balance is computed as Actual's app
  computes it (split parents, every date); transaction rows come with
  splits as their children. An unknown account id is `not-found`, a
  day that doesn't exist is `invalid-request`.
  A new read is a method here, a module that implements it, and one
  line in the wire's table (`src/principals/protocol.ts`).
- `EditableSource` (`editable.ts`): a `BudgetSource` that also has `openToEdit()`, refused
  (`writes-off`) unless it was made with `writes`. It returns a
  `BudgetEditor`: the reads, and the `BudgetChanges` (`change-kinds/`:
  `createTransaction`, `createTransfer`, `setCategory`, `setCleared`,
  `reconcileAccount`, `updateTransaction`, `deleteTransaction`, `setBudgeted`,
  `moveBudgeted`, `setSchedule`, `updateSchedule`, `paySchedule`,
  `skipSchedule`, `createSchedule`, `createAutomation`,
  `deleteAutomation`, `createCategory`, `updateCategory`, `deleteCategory`,
  `createCategoryGroup`, `updateCategoryGroup`, `deleteCategoryGroup`,
  `createRule`, `updateRule`, `deleteRule`, `mergePayees`), of which one open
  takes one
  ([decision 0019](../../docs/decisions/0019-writes-are-off-and-one-at-a-time.md)).
  A new change is a module and one line there ([below](#adding-a-change)).
- `BudgetList`: the budgets one API key opens, before any is chosen
  (`list-budgets.ts`): their sync ids, names, and which are encrypted. A key
  the server refuses is a failure, never an empty list.
- `ActualError`: every failure, with a `code` and a fixed message (the
  refusals to reconcile an account, to change what is budgeted, to delete a
  category and to merge payees add the amounts or the counts there are).
  Three codes are a worker-backed source's (`credential-unreadable`,
  `worker-failed`, `timeout`), so the tools see one kind of error.
  Nothing Actual's library says is passed on except a short code, so no
  URL, path or credential reaches a log through an error.

`format.ts` writes an amount as the app does (`formatAmount`) and
reads the format from the prefs; `currencies.ts` is Actual's currency
table, copied because the library doesn't export it, and checked
against the installed library by its test. Neither imports the
library, so the tools import `format.ts` directly.

`days.ts` is arithmetic on days and months as text, and
`schedule-status.ts` where a schedule stands on a day, as the app shows
it. Both are plain code without the library or a clock, so the tools
import them directly too.

Each kind of read is its own module, and `local.ts` only checks that
the budget is open: `transactions.ts`, `categories.ts`,
`rules.ts`, `budget-months.ts`, `schedules.ts`, `reconciliation.ts`,
`automations.ts` and `rehearse-automations.ts`. `query.ts` is how they ask the
library: every throw becomes a fixed message, and an answer of an
unexpected shape is a failure. Every query runs through its `runQuery`, as
Actual puts an id in its SQL as it is: `query-filter.ts` makes each text of a
filter safe, so an id or a name with anything in it finds itself or nothing.
What is selected, worked out, grouped or ordered by, and a filter's fields,
are names written in the code: any other text there is refused.
`library-calls.test.ts` fails on a query that goes around it.

That is for the queries here. Some of what Actual does with a message puts an
id in SQL itself, which `runQuery` doesn't see: `ids.ts` says which ids are
safe for it, and `changes.ts`, `automations.ts` and `rules-run.ts` ask it
before they send one. A new message with an id in it needs the same reading of
Actual's handler.

A change is made in three steps, the first plain functions over plain data.
[changes.md](changes.md) has what makes one wrong, and draws the path of each
that has several ways to end.

- **What the budget can't hold is refused:** `write-rules.ts` for a new
  transaction and a category, `transfer-rules.ts` for a new transfer,
  `edit-rules.ts` for an update or a delete, `cleared-rules.ts` for marking
  several cleared, `reconcile-rules.ts` for reconciling an account,
  `budget-rules.ts` for what is budgeted, `schedule-rules.ts` for schedules.
  `schedule-terms.ts` says a schedule's amount and dates from Actual's
  conditions, and back. `automation-rules.ts` is for budget automations, and
  `automation-terms.ts` says one from what Actual stores, and back.
  `automation-list.ts` says which automations a stored list is: it alone knows
  that a refill is stored in two.
  `category-rules.ts` is for categories, over what `category-use.ts` reads that
  one has, `category-group-rules.ts` for their groups, and `positions.ts` says
  where one goes in Actual's order. `rule-checks.ts` is for the person's rules.
  `rule-terms.ts` says what one is from what Actual stores, and back, or that it
  can't be said, and then it is never written; `rule-text.ts` says it in a line,
  which a call gives back to say which rule it saw. `merge-rules.ts` is for
  merging payees, over what `payee-use.ts` reads that each has. `new-rows.ts`
  says which rows a new one becomes, for a transaction.
- **Its kind makes it** (a module in `change-kinds/`), over the
  `ChangeCopy` that `changes.ts` gives it: reading the copy, writing one
  change in it, and reading it back. For a new transaction, `rules-run.ts`
  runs the person's rules over it, saving nothing; `schedule-link.ts` takes
  the schedule it pays from what they say, and `rule-fill.ts`, plain code, an
  empty category or notes, and what to report.
- **`deliver-change.ts` sends it,** and resolves only once Actual's server
  has it. Before that it keeps Actual's schedule service asleep in the copy,
  which a successful sync would wake
  ([decision 0040](../../docs/decisions/0040-schedules-are-changed-paid-and-created-by-five-tools.md)).

`library-calls.test.ts` keeps the library's calls that write to `changes.ts`
and `deliver-change.ts`, trying automations to `rehearse-automations.ts`,
and running the rules to `rules-run.ts`, for `changes.ts` and
`schedule-link.ts` alone.

### Adding a change

Write a module in `change-kinds/`, a `ChangeKind` (`kind.ts`), and add it
to the list in `change-kinds/index.ts`. The module says:

- `parse`: how what was asked is checked when it reaches the worker;
- `idsAsked` and `touched`: the ids its `write` line in the log has;
- `make`: its checks, then the change, over the `ChangeCopy`;
- `maxReason`, only if its refusal needs more than the 300 characters that
  the main process takes from a worker, as one that names many rows does.

The method on `BudgetChanges`, the worker's side, a tool's access, the log
and the tests' fake all follow from the list. The tool that asks for it is
a module of its own ([src/tools/](../tools/README.md)).

A kind never calls Actual's library: the main process loads it too. One
that must write what `ChangeWriter` can't yet needs a method there, and one
that sends another message to the library is allowed on purpose, in
`library-calls.test.ts`.

`connection.ts` says whether a connection is well formed (the server
URL, the API key's and the sync id's shapes, as Actual's server checks
them), with a fixed reason and the field it is about. It doesn't
import the library: configuration uses it to name the wrong variable,
and `local.ts` checks the same again.

`copies.ts` makes each open's private temporary directory (owner-only,
a fixed prefix, a marker naming the process) and sweeps the ones a
killed run left: only directories it can prove it made, whose process
is gone. A removal tries again, for up to a second, while a write the
library had under way lands in the directory, and takes the marker last,
putting it back if the directory stays: a copy it could not remove is
still the sweep's, which tells its caller of one it can't remove either,
with the system's code. A kill just after the marker went, or a marker
that can't be written back, leaves a directory no sweep knows, with the
budget already gone from it. `BudgetSource.dispose()` removes the copy at
once, even mid-read, for a process about to exit on a signal or a crash.

`local.ts` implements it in the current process with
`createLocalBudgetSource(connection)`. Actual's library keeps one
server, one token and one open budget per process, so a process gets
one connection for its whole life: a second call throws
`process-claimed`, and one source has at most one reader open. Once a
budget is open the library holds no token (but while a change is sent); the copy, which Actual
writes the token into, is in a private temporary directory removed on
close.

## Credentials

An Actual server API key, only
([decision 0005](../../docs/decisions/0005-per-person-api-keys-only.md)):
new in Actual 26.12, made while signed in as the person, and scoped by
the server to the budgets chosen when it was made. Passed to the
library as its `sessionToken`. A server password is refused with a
message that says why: in password mode it opens every budget on the
server.

## Versions

`@actual-app/api` and the `actualbudget/actual-server` image move
together; the end-to-end harness refuses to run if they differ.

| `@actual-app/api` | `actualbudget/actual-server` | checked |
| --- | --- | --- |
| 26.12.0 | 26.12.0 (`sha256:8d54b667…3316`) | 2026-12-21 |

The full digest is in `test/harness/actual-server.ts`. What was read in
each one's source is said in comments where it is relied on:
the modules that rely on it here, `test/harness/` and `test/seed/`.
