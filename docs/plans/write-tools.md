# Phase 10: write tools, off unless turned on per person

Status: built and reviewed (#11), its findings fixed; the choices "To confirm" wait
for the user
Updated: 2026-12-22

## Why a phase of its own

v1 is read-only, and that is enforced, not just promised: opening a
budget skips the schedule service, drops the session once the copy is
open, and never syncs up (decision 0004). A write needs the opposite for
one moment: a session, and a change sent and confirmed. So a write is a
**mode of one worker**, for one call, designed and tested on its own, not
a flag over the read-only code. The invariant in AGENTS.md stands: write
tools are off unless configured on, per person.

## What is being built

The choices are
[decision 0019](../decisions/0019-writes-are-off-and-one-at-a-time.md).

- **A setting per person,** `"writes": true` in their entry of the
  principals file, or `ACTUAL_WRITES=true` in the one-person form. Off by
  default; anything but `true` or `false` refuses to start.
- **Off means not there.** The write tools are not registered for that
  person, so a model can't see them and a forged call to one is an unknown
  tool, refused before any worker starts. Behind that, the person's source
  refuses to open for a change, and a worker not started for one refuses
  it too. Reads, whoever's, run as before, with no way to write.
- **Two tools** (below), each changing one thing.
- **Annotations on every tool,** old and new: `readOnlyHint`,
  `destructiveHint`, `idempotentHint`, `openWorldHint`.
- **Exactly once.** A create takes a `requestKey`; the transaction's id is
  made from it, so a repeat finds the first one instead of adding another.
- **Confirmed, or said not to be.** After a change the worker syncs, reads
  the row back and answers what it is now. A sync that Actual's server
  didn't confirm is an error that says so (`write-unconfirmed`), and that
  repeating the same call is safe.
- **A `write` line in the log** per change: the person, the tool, the ids
  touched, the outcome. No amount, name or note.

| tool | what it does | hints |
| --- | --- | --- |
| `create_transaction` | adds one plain transaction to one account | not destructive, idempotent |
| `update_transaction_category` | sets, changes or clears the category of one transaction | destructive, idempotent |

`update_transaction_category` replaces a category only when told which one it
replaces, and refuses if the transaction has another by then. That is its
confirmation: it needs no second call, and no state in the server.

## What makes a write wrong

Each is a test, most against the real Actual:

- **Amounts.** Actual stores every currency in hundredths, so 1000 meant
  as ¥1,000 would be ¥10. An amount is text in the currency's own units,
  as a person writes it, and a direction, never cents nor a sign; decimals
  are refused in a currency that has none.
- **Off-budget accounts** can't hold a category: Actual drops it silently
  (`batchUpdateTransactions`). Refused, with the reason.
- **Transfers.** The payee that stands for an account would make half a
  transfer: refused. So is a category on a transfer between two on-budget
  accounts (or two off-budget ones), which Actual clears.
- **Splits.** The whole of a split has no category: refused. A part of one
  can be categorized, and nothing else of it changes.
- **Closed accounts:** no new transaction.
- **Dates** are real days, at most ten years back and one ahead: Actual's
  budget starts three months before the first transaction, so a mistyped
  year would add centuries of empty months for everyone.
- **Names** that match nothing, or several, are refused. A payee that
  doesn't exist is made only when asked for as new.
- **A likely duplicate** (same account, day, amount and payee) is refused
  unless the call says that it isn't one. A split counts as one, by its
  whole.
- **A request key** used again with any field different is refused.
- **Rules.** The person's rules in Actual aren't run, and none is learned:
  what is written is what was asked.

## Order of the work

1. Annotations: a rule of the registry's test, for reads and writes.
2. The setting, and its path to the tools and to the worker.
3. The adapter's write mode: the rules as plain functions, the two
   changes, the sync and its confirmation; the allow-only list of the
   library's calls says which module may make them.
4. The two tools, the log line, the server's instructions.
5. The seed: a budget for writes, and one in yen, encrypted.
6. End to end, then mutations of each guard.
7. The docs: every page that says "read-only".

## Done means

- with writes off, everything as before: `tools-write-nothing-*`,
  `no-write` and the reads' allow-only list unchanged; a person without
  writes sees no write tool, and a forged call starts no worker and asks
  Actual nothing, while another person on the same server has them on;
- each write lands once on the server: read back from a fresh download, a
  repeat adds no sync message, and one whose answer was lost says
  `write-unconfirmed`, then finds what landed when repeated;
- each refusal above leaves the server's copy as it was;
- a write works on an encrypted budget, and in yen;
- a log line per write, with none of what was asked;
- a mutation of each guard fails a test;
- the docs say who can change what, and how to turn it on.

## Not in this phase

Left out as the smallest useful set, each a module to add when asked for:

- `update_transaction_cleared`; `update_transaction` (amount, date,
  account, payee, notes) and `delete_transaction`, both with a preview first;
- creating a split or a transfer; categorizing several at once;
- the budget itself: a category's amount for a month, moving money
  between categories, holding for next month, rollover.

Later, if ever asked for: payees, categories and groups, rules, schedules,
closing and reopening accounts. Never: running bank sync, importing or
exporting budget files, deleting a budget or an account with history.

What a later tool must not get wrong, found while planning: updating a
split's part without its amount must not set it to 0, and an edit whose
parts no longer add up is refused, not "fixed"; a transfer is made with
both sides, linked, after checking that the other side isn't there
already; a new category doesn't inherit its group's income flag; a budget
amount on an income category of an envelope budget is a row nobody sees; a
schedule's range needs a range, not a number.

## To confirm

Taken without the user, each cheap to change. The same list is on #11 and
in [decision 0019](../decisions/0019-writes-are-off-and-one-at-a-time.md),
which says where to change each:

1. **Tools:** `create_transaction` and `update_transaction_category`
   only; `update_transaction` and `delete_transaction` come later, if at
   all.
2. **Opt-in:** per person, on or off, set by whoever runs the server;
   off by default.
3. **Confirmation:** none from the server; the AI client asks, by the
   tool's hints. A category is replaced only by naming the current one,
   which catches a stale read, not a model acting unasked.
4. **Undo:** no tool. The answer names the previous category; a
   transaction added by mistake is deleted in Actual.
5. **Log:** one `write` line per change, with the ids of the transaction
   and of a payee it made.
6. **Rules:** the person's rules in Actual are not run on what is added,
   and none is learned.
7. **Limits:** a day at most ten years back and one ahead (a mistyped
   year within that still adds its empty months to the budget); a likely
   duplicate (same account, day, amount and payee) refused until the
   call says it is another; a request key used again with anything
   different refused.
