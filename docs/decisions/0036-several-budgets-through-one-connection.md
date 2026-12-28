# 0036. One person uses several budgets through one connection, each named in the call

Date: 2026-12-28
Status: accepted; what is under "Decided by the maintainer" was decided on
2026-12-28 (#34), and the choices under "To confirm" were taken while
building. Refines [0007](0007-a-worker-per-person.md),
[0010](0010-a-worker-per-read.md),
[0019](0019-writes-are-off-and-one-at-a-time.md) and
[0025](0025-the-file-and-the-database-together.md): what they say of a
person's budget, source and stamp is now of each of their budgets

## Context

A person may keep a budget for the household and another for a small
business. The first invariant, that a person reaches only their own
credential and budgets, must hold with several, and so must one more thing:
an answer or a change is about the budget that was meant.

Read for this:

- **Keys** (sync-server and web app 26.12.0, in the image). The server takes
  a list of budgets for a new key (`fileIds`, `src/app-api-keys.ts`). Its app
  always sends one, the budget that is open. So a key made in the app opens
  one budget, and one that opens several can only be made by asking the
  server directly.
- **Names.** Actual's own name for a budget can be changed by anyone who
  shares it, and two budgets can have the same.
- **Ids of what is added** are made from the request's key alone (0019), and
  each budget is a file of its own. Nothing in one says that a key was used
  in another.
- **The server's instructions.** Claude Code cuts them at 4,096 characters,
  2,048 before its version 2.1.296
  (<https://code.claude.com/docs/en/mcp.md>, read 2026-12-28).

## Decided by the maintainer

- One connection. Every tool takes `budget`; left out, the call is refused
  with the names. No default. Every answer names the budget it used.
- Nothing changes for a person with one budget.
- `list_budgets` gives the names, and whether each may be changed. Changes
  are allowed per budget, off unless turned on.
- A budget is chosen by its name only. After a rename the old name is
  refused, with the current ones.
- One read at a time per person, not per budget.
- A write repeated with the same request key in another budget is refused.
- Over stdio, several budgets need the principals file.
- The log names a budget by a neutral id, never by its name.

## Decision

**In the principals file an entry has `budgets`,** a list, instead of
`syncId`, `encryptionPasswordFile` and `writes`, which are each budget's
own. `serverUrl` and `apiKeyFile` are the entry's, for all of them, and a
budget may have its own. One with a `serverUrl` of its own must have an
`apiKeyFile` of its own: the entry's key never goes to another server. An
entry without the list is one budget, as it is written.

It refuses to start with an empty list, a budget without a name, two whose
names differ only in upper or lower case or in spaces, the same Sync ID
twice, or `writes`, `syncId` or `encryptionPasswordFile` beside the list,
where it isn't clear which budget they are for. The refusal gives the
budget's place in the list, never its name, as it goes to the log.

**A person has a list of budgets,** each with an id, a name, whether it may
be changed, a stamp and its worker's spec (`Person` in
`src/principals/directory.ts`). The pool keeps a source per budget and stamp.
One taken away, or changed, has its work stopped, and the others go on. A
list whose budgets can't be told apart is refused there too, whatever gave
it.

**All of a person's sources share one line.** A second copy of a budget in
memory at the same time is what one line per budget would cost, times the
people.

**The tools don't know of several.** Each budget has the tools and the source
it would have alone, and one wrapper (`src/tools/several-budgets.ts`) makes
one list of them: it adds `budget` to each tool's input and answer, and runs
the call with the tools of the budget it names. A call can't mix two, as no
tool ever has more than one. A failure says its budget as well.

**A person with one budget doesn't pass through the wrapper,** also when it is
in a list.

**`budget` is an enumeration of the person's names** in each tool's schema,
so a client sees them without asking. They are in that person's own tool list
and refusals, and nobody else's: a person's tools are made from their own
budgets.

**The write tools are there if any budget may be changed.** For the others
they are refused (`writes-off`) before a worker starts, and that budget's
source, worker and adapter would each refuse as well (0019).

**A key is remembered with its budget,** in the memory of the main process,
per person, as a hash (`src/tools/used-keys.ts`). It counts as used from when
the call begins, so of two at once in two budgets one is refused. It is free
again only when every call with it was refused before anything could be saved,
so that a call sent to the wrong budget by mistake can be sent to the right
one. `write-unconfirmed`, or an error nobody foresaw, keeps it.

What that doesn't cover:

- **A restart** forgets every key. A call whose answer was lost, repeated after
  a restart and in another budget, is added there too. In the same budget it
  still finds the first, as that is in the budget.
- **More than 10,000 keys** of one person since the start: the oldest are
  forgotten.
- **Two servers** for the same person don't know of each other's.
- **A repeat with another key** is a new request, in any budget. The check for
  a likely duplicate looks only in the budget named.

**The log's `budget`** is `b-` and 12 characters of the SHA-256 of the Sync
ID. It is on each line about one budget, also for a person with one, and
stays the same after a rename or another order.

**The check at start, over stdio, opens every budget,** in turn, within the one
time limit, and any that doesn't open stops the start.

**The guide's limit goes from 1,500 to 2,500 characters** (`guide.test.ts`). It
was there to keep it short, and with what comes before it, under 700, the
whole stays under what Claude Code reads. What someone with several budgets
must know comes first in it.

## To confirm

| # | choice | to change it |
| --- | --- | --- |
| 1 | **A budget may have its own key, or server and key.** The app makes keys for one budget each, so most people need a key per budget. | `SHARED_FIELDS` in `src/principals/map.ts` |
| 2 | **Names** are compared exactly in a call, upper and lower case included, and have up to 50 characters. | `src/principals/budget-names.ts`, `several-budgets.ts` |
| 3 | **Over stdio one budget that doesn't open stops the server,** though the others would. | `checkBudgets` in `src/startup-check.ts` |
| 4 | **A failure names its budget** too, not only an answer. | `failureIn` in `several-budgets.ts` |
| 5 | **The log's id is made from the Sync ID,** so whoever has the Sync ID can tell which budget a line is about. Two people who share a budget have the same id. | `budgetId` in `budget-names.ts` |

## Alternatives

- **A connection, or a server, per budget.** The client would have every tool
  once for each.
- **A tool that chooses the budget for the calls after it.** The server keeps
  nothing between requests (0012), and two conversations of one person would
  change it for each other.
- **The Sync ID or Actual's name as the name.** The first says nothing to a
  person or a model; the second is anyone's to change, and may be another's.
- **`budget` in each tool's module.** Every new tool would have to remember
  it, and one that forgot would answer from the wrong place.
- **The budget in the ids made from a key.** A repeat in another budget would
  then be a new transaction, which is what must not happen.
- **Looking for the key's ids in the person's other budgets.** It would hold
  after a restart too, but every change would download all of them, and one
  that doesn't open would stop changes in the others.
- **Keeping the keys in a file.** Over stdio and with `tokens` the server
  writes nothing to disk, and this would be the one thing it keeps.

## Consequences

- A tool added later has several budgets without doing anything
  ([src/tools/README.md](../../src/tools/README.md)). Its schemas must be
  objects without a `budget` field, and one that adds something must call its
  key `requestKey`: tests hold them to it.
- A person with several budgets waits for their own reads of any of them.
- Whoever enrolls on the page has one budget. Their list can give several
  through the same interface. When someone goes from one budget to two while
  the server runs, the keys used before that aren't remembered.
- A budget added to the principals file needs a restart, as a person does.
