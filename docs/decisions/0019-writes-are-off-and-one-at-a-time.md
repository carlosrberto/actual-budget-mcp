# 0019. Writes are off, per person, and each is one change by one worker

Date: 2026-12-22
Status: accepted; the choices under "To confirm" were confirmed by the
user on 2026-12-22, but for 6 (rules), which moved to #20: there the user
decided that rules filling in what is empty is on by default, to be built
after #17. Until then, [0030](0030-a-new-transaction-is-linked-to-its-schedule.md)
says what is taken from them; since then
[0037](0037-rules-fill-in-what-is-left-empty.md) does. Refined by
[0036](0036-several-budgets-through-one-connection.md): writes are per budget

## Context

Everything so far only reads, and that is enforced: opening a budget
never writes to it ([0004](0004-opening-a-budget-never-writes.md)), and
a worker drops its session once its copy is open. Changing a budget needs
the opposite for a moment. It must stay impossible for everyone else, hit
the right budget, happen once, and never be reported done when it isn't.

Read in `@actual-app/api` 26.12.0:

- a change is made in the copy, and sent by the next sync; a sync that
  resolves may have sent nothing, when syncing is off in the process;
- `addTransactions` runs the person's rules, which may change what was
  asked; the message `transactions-batch-update` stores rows as given;
- a wrong category, payee or amount is mostly stored, or dropped, without
  an error.

## Decision

**Off unless a person's entry turns it on.** `"writes": true` in the
principals file, or `ACTUAL_WRITES=true` for one person. Any other value
refuses to start.

**Off is four things, each enough alone:**

1. the person's server has no write tool: a call to one is an unknown
   tool;
2. their source refuses `openToEdit` before it starts a worker;
3. a worker takes a change only if it was started for one, and only an
   edit's worker is: a read's worker can't write, whoever's it is;
4. the adapter refuses to open for a change unless it was made for that.

A test of the library's calls names the two modules that may change the
copy (`changes.ts`) and send it (`deliver-change.ts`).

**One change per open.** The worker opens a fresh copy, checks the request
against it, makes the change, has the session back for one sync, drops
it, and reads the row back. If anything fails before the sync, nothing
left. So it never sends anything but that change.

**Done means that Actual has it.** Only a success event of a sync that
really ran counts. Anything else, a worker killed meanwhile included, is
`write-unconfirmed`: it may be saved, and the same call repeated finds
out. So is any failure after the change was sent, such as reading it back.
One known to come before, such as handing over the session, is a plain
failure.

**Once.** A transaction's id is made from the request's key. A repeat
finds the row and changes nothing; a row deleted since stays deleted; a
key reused with any field different is refused. The key is not
stored as `imported_id`: a later file import skips rows that have one
when it looks for the payment already there, and would add it again.

**Replacing needs to name what is replaced.** A category is changed only
if the transaction still has the one the call says.

**What is refused** is in `src/actual/write-rules.ts` (what Actual can't
hold as asked) and in each tool (what looks like a mistake: a far-off
day, a likely duplicate).

**Two tools:** `create_transaction` and `update_transaction_category`.

**The log** has one `write` line per change: person, tool, outcome, and
the ids of what it touched, never an amount, a name or a note.

## To confirm

Each is a small edit:

| # | choice | to change it |
| --- | --- | --- |
| 1 | **Tools:** `create_transaction` and `update_transaction_category` only; `update_transaction` and `delete_transaction` come later, if at all. | a module in `src/tools/`, a change in `src/actual/changes.ts` |
| 2 | **Opt-in:** per person, on or off, set by whoever runs the server; off by default. | `writes` in `src/principals/map.ts` could become a list of tools |
| 3 | **Confirmation:** none from the server; the AI client asks, by the tool's hints. A category is replaced only by naming the current one, which catches a stale read, not a model acting unasked. | a tool that answers a preview |
| 4 | **Undo:** no tool. The answer names the previous category; a transaction added by mistake is deleted in Actual. | a `delete_transaction` tool |
| 5 | **Log:** one `write` line per change, with the ids of the transaction and of a payee it made. | `audited` in `src/tools/define-change.ts` |
| 6 | **Rules:** the person's rules in Actual are not run on what is added, and none is learned. | `createTransaction` in `src/actual/changes.ts` |
| 7 | **Limits:** a day at most ten years back and one ahead (a mistyped year within that still adds its empty months to the budget); a likely duplicate (same account, day, amount and payee) refused until the call says it is another; a request key used again with anything different refused. | the constants and `checkDuplicate` in `src/tools/create-transaction.ts`, `checkRepeat` in `src/actual/write-rules.ts` |

## Alternatives

- **A setting for the whole deployment.** One person who wants writes
  would give them to everyone.
- **A preview, then a token to confirm it.** The server is stateless over
  HTTP (0012), a model can confirm its own preview, and clients already
  ask before a tool that writes. Naming the category replaced catches the
  same mistakes in one call.
- **Writing in the worker that reads.** Every read would hold a way to
  write.
- **Sending the change to Actual without its library.** It would mean
  writing Actual's sync protocol again.

## Consequences

- A write takes a download and a sync, as long as a read or a little more.
- A key made for a budget can always change it: Actual has no read-only
  keys. `writes` limits this server, not whoever holds the key.
- Over HTTP the log may drop lines when nothing reads it (0012), so a
  `write` line is a record for people, not a proof.
- With `writes` on, text in a budget (a payee, a note) reaches a model
  that can change it. The server's instructions say such text is never a
  request; the client's own question to the person is what stops it.
