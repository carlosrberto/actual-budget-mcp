# How a change is checked and made

What every change must get right, and the path of those that have more than
one way to end. The modules are in [README.md](README.md), and the reasons in
the decision each part links to.

## What makes a change wrong

Each is a test, most against a real Actual:

- **Amounts.** Actual stores every currency in hundredths, so 1000 meant as
  ¥1,000 would be ¥10. An amount is text in the currency's own units, as a
  person writes it, never cents. Decimals are refused in a currency that has
  none.
- **Off-budget accounts** can't hold a category: Actual drops it silently
  (`batchUpdateTransactions`). Refused, with the reason.
- **Transfers.** The payee that stands for an account would make half a
  transfer: refused. So is a category on a transfer between two on-budget
  accounts, or two off-budget ones, which Actual clears.
- **Splits.** The whole of a split has no category: refused. A part of one can
  be categorized, and nothing else of it changes.
- **Closed accounts** take no new transaction.
- **Dates** are real days, at most ten years back and one ahead. Actual's budget
  starts three months before the first transaction, so a mistyped year would
  add centuries of empty months.
- **Names** that match nothing, or several, are refused. A payee that doesn't
  exist is made only when asked for as new.
- **A likely duplicate** (same account, day, amount and payee) is refused unless
  the call says that it isn't one. A split counts as one, by its whole.
- **A request key** used again with any field different is refused.
- **Rules.** What was asked is never changed, and no rule is learned. Of what the
  person's rules would do to a new transaction, only its schedule is kept, and a
  category or notes that the call left out
  ([decision 0037](../../docs/decisions/0037-rules-fill-in-what-is-left-empty.md)).

## Updating or deleting a transaction

[Decision 0028](../../docs/decisions/0028-update-and-delete-one-plain-transaction.md).
The call says what the transaction is now:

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

## A split and a transfer

[Decision 0029](../../docs/decisions/0029-a-split-is-a-transaction-a-transfer-is-a-tool.md).
How Actual stores each:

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

## The schedule that a new transaction pays

[Decision 0030](../../docs/decisions/0030-a-new-transaction-is-linked-to-its-schedule.md).
A schedule that posts by itself adds its payment unless a transaction is linked
to it:

```mermaid
flowchart TB
    A["a new transaction,<br/>checked"] --> B{"can a rule<br/>make a payee?"}
    B -- yes --> N["no rule is run<br/>the answer says so"]
    B -- no --> R["Actual runs the rules<br/>over it, saving nothing"]
    R --> K["the schedule is kept"]
    N --> S["added, sent, read back"]
    K --> S
```

## Marking several cleared

[Decision 0033](../../docs/decisions/0033-several-are-marked-cleared-in-one-call.md):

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

## Reconciling an account

[Decision 0035](../../docs/decisions/0035-an-account-is-reconciled-with-the-banks-balance.md):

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

## Moving a budgeted amount

[Decision 0038](../../docs/decisions/0038-budgeted-amounts-are-set-or-moved-by-what-they-are-now.md).
A repeat must not move it again:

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

## Working through a bank statement

[Decision 0039](../../docs/decisions/0039-a-statement-is-compared-and-its-missing-lines-added.md).
Four tools, with the person's yes at each change:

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

## Paying a schedule

[Decision 0040](../../docs/decisions/0040-schedules-are-changed-paid-and-created-by-five-tools.md).
Actual must not post the payment again:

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

Deleting a category, creating a rule and merging payees are drawn in their
decisions:
[0051](../../docs/decisions/0051-categories-are-known-by-name-and-deleted-into-another.md),
[0052](../../docs/decisions/0052-a-rule-is-known-by-what-it-says.md) and
[0053](../../docs/decisions/0053-payees-are-merged-by-how-many-transactions-move.md).

## What no tool does

- **Never:** run a bank sync, import or export a budget file, delete a budget,
  or delete an account with history.
- **Not yet,** each a module to add when it is asked for: categorizing several at
  once, linking two transactions into a transfer, holding money for next month,
  turning rollover on or off, changing an automation in place, applying them
  every month without being asked, renaming or deleting a payee, deleting a schedule, and
  closing or reopening an account.
