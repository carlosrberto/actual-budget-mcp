# Phase 10: write tools, off unless turned on per person

Status: in progress. Everything is built and reviewed. Tried from a real client:
the first two tools (#11), updating, deleting, splits, transfers and the link to
a schedule (#17), the cleared state (#28) and reconciling an account (#29). Left,
for the maintainer: trying the rest from a real client, which is what rules fill
in (#20), budgeted amounts (#35), a bank statement (#36), schedules (#38), budget
automations (#47), and categories, rules and payees (#54)
Updated: 2026-12-30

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
- **Twenty-eight tools,** each making one change: the two below, those of
  [#17](#updating-and-deleting-a-transaction), that of
  [#28](#marking-transactions-cleared), that of
  [#29](#reconciling-an-account), which also adds one that reads, the two
  of [#35](#budgeted-amounts), the one of
  [#36](#checking-a-bank-statement), with another that reads, the five of
  [#38](#schedules), the three of [#47](#budget-automations), with one that
  reads, and the ten of [#54](#categories), with one that reads.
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
| `create_transaction` | adds one transaction to one account | not destructive, idempotent |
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
- **Rules.** What was asked is never changed, and no rule is learned. Of
  what the person's rules would do, only the link to a schedule is kept
  ([below](#the-schedule-it-pays)), and a category or notes that
  `create_transaction` was asked without
  ([below](#what-the-rules-fill-in)).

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

## Updating and deleting a transaction

Issue #17. The choices, and what Actual's code does to a split, a transfer,
a reconciled and a deleted transaction, are
[decision 0028](../decisions/0028-update-and-delete-one-plain-transaction.md).

| tool | what it does | hints |
| --- | --- | --- |
| `update_transaction` | changes the account, day, amount, payee or notes of one transaction | destructive, idempotent |
| `delete_transaction` | removes one transaction, for good | destructive, idempotent |

Both take `current`: the transaction as the call believes it is. The
worker compares it with the budget before it changes anything:

```mermaid
flowchart TD
    A["the call: an id, the transaction<br/>as it is now, what to change"] --> B{is it done already?}
    B -- yes --> C[answer: nothing changed]
    B -- no --> D{"a transfer, a split, reconciled,<br/>in a closed account?"}
    D -- "yes, and the change<br/>would touch that" --> R[refused, nothing sent]
    D -- no --> E{can the budget hold<br/>the new values?}
    E -- no --> R
    E -- yes --> F{is it still<br/>as the call says?}
    F -- no --> S["changed-since, nothing sent"]
    F -- yes --> G[one row changed, sent, confirmed]
    G --> H["answer: as it was, as it is<br/>log: ids only"]
```

### Creating a split or a transfer

The same issue; the choices, and how Actual stores both, are
[decision 0029](../decisions/0029-a-split-is-a-transaction-a-transfer-is-a-tool.md).

| tool | what it does | hints |
| --- | --- | --- |
| `create_transaction`, with `splits` | adds one payment divided among categories | not destructive, idempotent |
| `create_transfer` | moves money between two accounts: both sides, linked | not destructive, idempotent |

```mermaid
flowchart LR
    subgraph split ["a split: one account"]
        W["the whole: -30.00<br/>payee, no category"] --> P1["part: -10.00, Food"]
        W --> P2["part: -20.00, Home"]
    end
    subgraph transfer ["a transfer: two accounts"]
        F["Checking: -50.00<br/>payee: Savings"] <-- "each names the other" --> T["Savings: +50.00<br/>payee: Checking"]
    end
```

### The schedule it pays

A schedule that posts by itself adds its payment unless a transaction is
linked to it, so each new one (plain, a split, a transfer) is linked to the
schedule the person's rules name for it, and the answer says which:
[decision 0030](../decisions/0030-a-new-transaction-is-linked-to-its-schedule.md).

```mermaid
flowchart TB
    A["a new transaction,<br/>checked"] --> B{"can a rule<br/>make a payee?"}
    B -- yes --> N["no rule is run<br/>the answer says so"]
    B -- no --> R["Actual runs the rules<br/>over it, saving nothing"]
    R --> K["the schedule is kept"]
    N --> S["added, sent, read back"]
    K --> S
```

### What the rules fill in

Issue #20. `create_transaction` takes from the person's rules a category or
notes that the call left out, never anything it gave, and the answer says
which. The choices, and the diagram, are
[decision 0037](../decisions/0037-rules-fill-in-what-is-left-empty.md).

### Marking transactions cleared

Issue #28. The choices, and what Actual does to a split, a transfer and a
reconciled transaction, are
[decision 0033](../decisions/0033-several-are-marked-cleared-in-one-call.md).

| tool | what it does | hints |
| --- | --- | --- |
| `update_transactions_cleared` | marks 1 to 100 transactions cleared, or uncleared | destructive, idempotent |

```mermaid
flowchart TD
    A["the call: cleared or not, and<br/>each one's id, day and amount"] --> B{"can every one<br/>be marked?"}
    B -- no --> R["refused: which ones, and why<br/>nothing sent"]
    B -- yes --> C{"are all<br/>so already?"}
    C -- yes --> D[answer: nothing changed]
    C -- no --> E["the others, and their splits' parts:<br/>one message, one sync"]
    E --> F{"can every one<br/>be read back?"}
    F -- yes --> G["answer: each as it is,<br/>and whether it changed"]
    F -- no --> U[write-unconfirmed]
```

### Reconciling an account

Issue #29. The choices, what Actual's app does, and why the locks and the date
land together, are
[decision 0035](../decisions/0035-an-account-is-reconciled-with-the-banks-balance.md).

| tool | what it does | hints |
| --- | --- | --- |
| `get_account_reconciliation` | where an account stands against its bank | reads only |
| `reconcile_account` | locks what is cleared and sets the last reconciled date | destructive, not idempotent |

```mermaid
flowchart TD
    A["the call: an account, the bank's<br/>balance, how many to lock"] --> B{"is the cleared balance<br/>the bank's?"}
    B -- no --> R["balances-differ: the difference<br/>nothing sent"]
    B -- yes --> C{"is that how many<br/>there are to lock?"}
    C -- yes --> E["the date, the locks and the splits' parts:<br/>one sync"]
    C -- "none is left,<br/>and as many are locked" --> D["answer: nothing changed,<br/>and when it was reconciled"]
    C -- "another number" --> S["changed-since<br/>nothing sent"]
    E --> G["answer: how many it locked,<br/>and where the account stands"]
```

### Budgeted amounts

Issue #35. The choices, and what Actual does in each kind of budget, are
[decision 0038](../decisions/0038-budgeted-amounts-are-set-or-moved-by-what-they-are-now.md).

| tool | what it does | hints |
| --- | --- | --- |
| `update_budget_month_amounts` | sets what is budgeted for 1 to 100 categories in one month | destructive, idempotent |
| `move_budgeted_amount` | moves an amount from one category to another in one month | destructive, idempotent |

A move, whose repeat must not move it again:

```mermaid
flowchart TD
    A["the call: a month, from, to, the amount,<br/>and what both have budgeted now"] --> B{"do both have<br/>what it says?"}
    B -- yes --> E["both amounts, and the line in the notes:<br/>one message, one sync"]
    B -- no --> C{"do both have what<br/>the move leaves?"}
    C -- yes --> D["answer: nothing changed"]
    C -- no --> S["changed-since: what both have<br/>nothing sent"]
    E --> F{"read again, do both<br/>have their amount?"}
    F -- yes --> G["answer: before and after"]
    F -- no --> U[write-unconfirmed]
```

### Checking a bank statement

Issue #36. How a line is matched, why Actual's import isn't used, and how
several are added at once, are
[decision 0039](../decisions/0039-a-statement-is-compared-and-its-missing-lines-added.md).

| tool | what it does | hints |
| --- | --- | --- |
| `get_statement_comparison` | 1 to 100 lines against one account: matched, missing, doubtful | reads only |
| `create_statement_transactions` | adds 1 to 100 transactions to one account, cleared, all or none | not destructive, idempotent |

The way through a statement, with the person's yes at each change:

```mermaid
flowchart TD
    A["the statement, read by the client:<br/>each line's day and amount"] --> B[get_statement_comparison]
    B --> D{"doubtful?"}
    D -- yes --> P["the person says<br/>which is which"]
    D -- no --> M
    P --> M{"missing?"}
    M -- yes --> C["create_statement_transactions:<br/>one call, each cleared"]
    M -- no --> U
    C --> U["update_transactions_cleared:<br/>what matched and isn't cleared"]
    U --> R["reconcile_account,<br/>with the bank's balance"]
```

### Schedules

Issue #38. The choices, and what Actual does with a schedule, are
[decision 0040](../decisions/0040-schedules-are-changed-paid-and-created-by-five-tools.md).

| tool | what it does | hints |
| --- | --- | --- |
| `update_transaction_schedule` | links a transaction to the schedule it paid, or unlinks it | destructive, idempotent |
| `update_schedule` | changes a schedule's amount, its dates, or both | destructive, idempotent |
| `create_schedule_payment` | adds the transaction that pays a schedule's next day | not destructive, idempotent |
| `update_schedule_next_date` | skips a schedule's next day | destructive, idempotent |
| `create_schedule` | creates a schedule | not destructive, idempotent |

A payment, which Actual must not post again:

```mermaid
flowchart TD
    A["the call: the schedule, the day it pays,<br/>the day it was paid, a request key"] --> B{"is there a transaction<br/>with that key's id?"}
    B -- "yes, the same" --> D["answer: nothing added,<br/>and the date isn't moved again"]
    B -- "yes, another" --> K["refused: the key was used"]
    B -- no --> C{"is that the schedule's<br/>next day, unpaid?"}
    C -- no --> S["refused<br/>nothing sent"]
    C -- yes --> E["the transaction, linked"]
    E --> F{"is the link enough<br/>for Actual to see it paid?"}
    F -- yes --> G["one sync"]
    F -- "no: early, or a day to come" --> H["the next date moved on,<br/>or the schedule completed"]
    H --> G
    G --> R{"read back,<br/>is it all there?"}
    R -- yes --> Y["answer: the payment and the schedule"]
    R -- no --> U[write-unconfirmed]
```

### Budget automations

Issue #47. The choices, what Actual does when it applies them, and why that is
done in a copy that is thrown away, are
[decision 0046](../decisions/0046-automations-are-worked-out-by-actual-in-a-copy.md).
Refilling a category up to an amount is issue #51 and
[decision 0050](../decisions/0050-a-refill-is-one-automation.md).

| tool | what it does | hints |
| --- | --- | --- |
| `list_budget_automations` | each category's automations and what they would budget; what applying some, or creating one, would do | reads only |
| `create_budget_automation` | adds a fixed amount, saving by a date, covering a schedule or refilling up to an amount to a category | not destructive, idempotent |
| `delete_budget_automation` | removes one automation, of any kind | destructive, idempotent |
| `apply_budget_automations` | budgets what those of 1 to 100 categories ask for in one month | destructive, idempotent |

Actual calls the feature experimental, so what is relied on is held by tests
that say what an update changed: `src/actual/automation-engine.test.ts` and
`test/e2e/automations-contract.test.ts`.

### Categories

Issue #54. The choices, and what Actual does with a category that is deleted,
are
[decision 0051](../decisions/0051-categories-are-known-by-name-and-deleted-into-another.md).

| tool | what it does | hints |
| --- | --- | --- |
| `create_category` | adds an empty category to a group, in a place | not destructive, idempotent |
| `update_category` | its name, group, place, and whether it is hidden | destructive, idempotent |
| `delete_category` | removes one; another takes what it has | destructive, idempotent |
| `create_category_group` | adds an empty spending group, in a place | not destructive, idempotent |
| `update_category_group` | its name, place, and whether it is hidden | destructive, idempotent |
| `delete_category_group` | removes one with no category in it | destructive, idempotent |

Moving and changing use messages of Actual's app that its API doesn't document,
held by `test/e2e/categories-contract.test.ts`. A name that matches nothing gets
close ones in the error, in every tool that takes a name.

The rules are
[decision 0052](../decisions/0052-a-rule-is-known-by-what-it-says.md):

| tool | what it does | hints |
| --- | --- | --- |
| `list_rules` | each rule in words and in parts, in the order they run | reads only |
| `create_rule` | adds a rule that sets the category, payee or notes | not destructive, idempotent |
| `update_rule` | its conditions, actions, and when it runs | destructive, idempotent |
| `delete_rule` | removes one that is no schedule's | destructive, idempotent |

Merging payees is
[decision 0053](../decisions/0053-payees-are-merged-by-how-many-transactions-move.md):

| tool | what it does | hints |
| --- | --- | --- |
| `merge_payees` | gives all that up to 50 payees have to another, and deletes them | destructive, idempotent |

### Order and done

The order of the work:

1. The adapter: the rules as plain functions (`src/actual/edit-rules.ts`), the
   two changes, their line in the worker's protocol.
2. The two tools, and what was there before in the log line.
3. The server's instructions: which tool for what (`src/tools/guide.ts`).
4. Splits and transfers: the adapter, then `splits` and `create_transfer`.
5. The link to a schedule (`src/actual/schedule-link.ts`).
6. End to end against the seeded budgets, then mutations of each guard.
7. The docs: `tools.md`, `writes.md`, privacy.md, how-it-works.md.

Done means:

- each change lands once, and changes the fields asked and no other row,
  read back from a fresh download and counted in sync messages;
- each refusal in decisions 0028 to 0030 leaves the server's copy as it was;
- a split's parts and a transfer's two sides land together, as Actual
  stores its own, and once; a repeat with any part or side different is
  refused;
- a schedule due today that posts by itself, paid here, isn't posted when
  Actual runs its schedules, while an unpaid one is;
- a delete whose answer was lost says `write-unconfirmed`, and finds the
  row gone when repeated;
- with writes off, nothing is different: the reads' allow-only list,
  `tools-write-nothing-*` and `writes-off` hold;
- the instructions name only tools the person has, and a test fails when
  a name in them isn't a registered tool.

## Not in this phase

Left out as the smallest useful set, each a module to add when asked for:

- categorizing several at once; linking two transactions into a transfer;
- of the budget itself: holding for next month, rollover;
- of automations: changing one in place, the kinds that Actual alone makes, the
  clean-up at the end of a month, and applying by itself every month.

Later, if ever asked for: renaming and deleting payees, deleting a schedule,
closing and reopening accounts. Never: running bank sync, importing or exporting
budget files, deleting a budget or an account with history.

## To confirm

Confirmed by the user on 2026-12-22; for 6, on #20, that it is on by
default. Each is
cheap to change. The same list is on #11 and in [decision 0019](../decisions/0019-writes-are-off-and-one-at-a-time.md),
which says where to change each:

1. **Tools:** `create_transaction` and `update_transaction_category`, and
   those of #17, whose own choices are in
   decisions [0028](../decisions/0028-update-and-delete-one-plain-transaction.md),
   [0029](../decisions/0029-a-split-is-a-transaction-a-transfer-is-a-tool.md)
   and [0030](../decisions/0030-a-new-transaction-is-linked-to-its-schedule.md).
   The choices of #28 are in
   [0033](../decisions/0033-several-are-marked-cleared-in-one-call.md),
   and those of #29 in
   [0035](../decisions/0035-an-account-is-reconciled-with-the-banks-balance.md),
   both confirmed on 2026-12-26. Confirmed on 2026-12-28: those of #35, in
   [0038](../decisions/0038-budgeted-amounts-are-set-or-moved-by-what-they-are-now.md),
   those of #38, in
   [0040](../decisions/0040-schedules-are-changed-paid-and-created-by-five-tools.md),
   and those of #36, in
   [0039](../decisions/0039-a-statement-is-compared-and-its-missing-lines-added.md).
   Confirmed on 2026-12-29: those of #47, in
   [0046](../decisions/0046-automations-are-worked-out-by-actual-in-a-copy.md).
2. **Opt-in:** per person, and per budget for someone with several, on or
   off, set by whoever runs the server; off by default.
3. **Confirmation:** none from the server; the AI client asks, by the
   tool's hints. A category is replaced only by naming the current one,
   which catches a stale read, not a model acting unasked.
4. **Undo:** no tool. The answer has what was there before.
5. **Log:** one `write` line per change, with the ids of the transaction
   and of a payee it made.
6. **Rules:** of what the person's rules in Actual would do to what is
   added, only the link to a schedule is kept
   ([0030](../decisions/0030-a-new-transaction-is-linked-to-its-schedule.md))
   and an empty category or notes filled in
   ([0037](../decisions/0037-rules-fill-in-what-is-left-empty.md), whose own
   choices were confirmed on 2026-12-28); none is learned.
7. **Limits:** a day at most ten years back and one ahead (a mistyped
   year within that still adds its empty months to the budget); a likely
   duplicate (same account, day, amount and payee) refused until the
   call says it is another; a request key used again with anything
   different refused.
