# Phase 10: write tools, off unless turned on per person

Status: draft; last, after all of v1 (docs/plans/v1-server.md: phase 8,
then 9, then 7)
Updated: 2026-12-22

## Why a phase of its own

v1 is read-only, and that is enforced, not just promised: opening a
budget skips the schedule service, drops the session once the copy is
open, and never syncs up (decision 0004). A write tool needs the
opposite for that person: a live session, a copy kept current, and
changes pushed and confirmed. So writes are a **write mode of the
worker**, designed and tested on their own, not a flag over the
read-only code. The invariant in AGENTS.md stands: write tools are off
unless configured on, per person.

## What it builds

- **A per-person setting**, `writes`, off by default. When it is off
  the write tools are **not registered** for that person: a model can't
  see them, let alone call them. When it is on, that person's worker
  runs in write mode; everyone else's stays read-only, and decision
  0004's no-write test keeps proving it.
- **Writes the client can see are writes.** Each write tool carries
  `readOnlyHint: false` and, when it changes or removes what exists,
  `destructiveHint: true`, so Claude and ChatGPT ask before each call.
- **A preview before anything destructive.** Deleting or changing an
  existing transaction is two calls: the first returns what would
  change and a short-lived confirmation token; the second, with that
  token, does it. Creating new things is one call.
- **Exactly once.** A retried call must not create a second
  transaction: each create takes or derives an idempotency key, stored
  with the transaction (Actual's `imported_id` field, read its source
  for the rules before relying on it), and a repeat returns the first
  result.
- **Read back and report.** After each write the worker syncs, reads
  what it wrote back from the server's state, and returns exactly what
  changed (ids, amounts as cents and formatted, before and after for
  updates). A sync the server didn't accept is an error, never a
  success.
- **An audit line per write** on the log: the person, the tool, the
  ids touched, the outcome. No amounts, names or notes, like every
  other log line.

## The tools, in the order to build them

First set, the ones a person asks for in a chat:

1. `create_transaction`: date, account, payee, category, amount,
   notes, cleared; a **split** (children that must sum to the parent);
   a **transfer** between two accounts, created with both sides.
2. `categorize_transactions`: set the category of one or several
   transactions, typically the uncategorized ones a read tool found.
3. `update_transaction`: change fields of an existing transaction
   (preview and confirm).
4. `set_cleared`: mark transactions cleared or not.
5. `delete_transaction` (preview and confirm).

Second set, the budget itself:

6. `set_budget_amount` for a category and month (absolute, or a change
   by an amount).
7. `move_budget_money` between categories, and to and from "to
   budget".
8. `hold_for_next_month` and its reset; `set_carryover` for a category.

Later, if ever asked for: renaming and merging payees, creating and
editing categories and groups, rules, schedules, closing and reopening
accounts. Never: running bank sync, importing or exporting budget
files, deleting a budget or an account with history.

## What makes a write wrong

Each is a test against the real Actual, written before the tool:

- **Amounts.** Since Actual 26.12 every currency is stored with two
  implied decimals; a write converts through the same money helper as
  the reads, and a test writes in a two-decimal currency and in JPY.
- **Splits.** Updating a split child without its amount must not set it
  to 0; an edit that would make children stop summing to the parent is
  refused, not "fixed".
- **Transfers.** Both sides are created and linked; a payee that
  happens to be an account's name must not silently turn an expense
  into a transfer and drop its category; the other side recorded twice
  (by a bank import a day apart) is checked for before creating.
- **Off-budget accounts** can't hold a category: Actual forces it to
  none and the update "succeeds" changing nothing. Such a write is
  refused with the reason.
- **Income categories.** Creating a category doesn't inherit the
  group's income flag, and creating a group can drop it: set it
  explicitly and read it back. Budget amounts on an income category in
  an envelope budget write a row nobody sees: refused.
- **Types.** `cleared` and `reconciled` are booleans, not strings;
  dates are `YYYY-MM-DD` and checked as dates; an id or name that
  matches nothing, or more than one thing, is an error, never a guess.
- **Schedules** (if they come): a range amount needs a range, not a
  single number.

## Testing

- The no-write test of decision 0004 still passes for every person
  without `writes`, including when another person on the same
  deployment has it on.
- Each tool: lands exactly once on the server (a retry with the same
  key changes nothing), reads back as reported, and fails cleanly on
  each case above.
- A person without `writes` sees no write tool in `tools/list`, and a
  forged call to one is refused before any worker is touched.
- Mutations on each guard fail a test.

## Done means

The first set works from Claude Code for a person with `writes` on,
each change is visible in Actual's app as reported, a person without it
can't write by any path, and the end-to-end suite proves all of it. A
decision record covers the write mode, the confirmation flow and
idempotency.

## Open questions

- Which of the first set the user wants first (adding a transaction
  from a chat, categorizing, or both).
- Whether the preview-and-confirm flow fits each client's own
  confirmation, or is too much friction for creates.
- Whether `writes` should be finer than on and off (per tool, or per
  account).
