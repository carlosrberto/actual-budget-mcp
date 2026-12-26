# 0033. Several transactions are marked cleared in one call, all of them or none

Date: 2026-12-24
Status: accepted; that one call takes several, all or nothing, was decided
by the user on 2026-12-24; the choices under "To confirm", and
`split.amount` in what the read tools answer, were confirmed by the user on
2026-12-26. Adds a tool to
[0019](0019-writes-are-off-and-one-at-a-time.md) and
[0028](0028-update-and-delete-one-plain-transaction.md), and a kind of name
to [0018](0018-a-tool-is-named-verb-first.md)

## Context

A person marks transactions as cleared while checking a bank statement, a
dozen or more at a time. One call for each would ask them to allow each.
Every other change here is of one transaction, and says all of it.

Read in Actual 26.12.0 (loot-core, bundled in `@actual-app/api`'s
`dist/index.js`; the app and the server in the repository
`actualbudget/actual`, at the tag `v26.12.0`):

**Splits.** Marking the whole marks its parts: `updateTransaction`
(`shared/transactions.ts`) rebuilds each with `makeChild`, which copies the
whole's `cleared`. A part has no button of its own (`StatusCell`,
`packages/desktop-client/src/components/transactions/TransactionsTable.tsx`),
and one selected alone gets its whole's state back.

**Transfers.** Each side has its own state. `updateTransfer`
(`server/transactions/transfer.ts`) copies the account, payee, notes, amount
and schedule to the other side, not `cleared`; `addTransfer` makes the other
side uncleared. The two banks show the money on days of their own.

**Reconciled.** The app leaves one out, without a word, when it marks several
(`onBatchEdit`,
`packages/desktop-client/src/hooks/useTransactionBatchActions.ts`), and
offers to unlock a single one. The server code checks nothing.

**Starting balances** are marked as any other row.

**One message is one unit.** `transactions-batch-update` writes all its rows
in one database transaction of the copy (`batchMessages`, `applyMessages`).
They leave in one request while they are under 4 MB
(`splitIntoSyncBatches`), and Actual's server stores a request's messages in
one transaction (`addMessages`, `packages/sync-server/src/sync-simple.js`).

## Decision

**`update_transactions_cleared`.** `update_<things>_<field>`, the noun
plural, is one field, set to one value, of several things. Only a field may
be changed so: there is no `update_transactions`, where each would need
changes of its own.

**One state per call.** All become cleared, or all uncleared. A statement is
checked in one direction, and "mark these twelve as cleared" is a question a
person can answer at a glance; a mixed list isn't.

**1 to 100 transactions,** as many as the longest page of
`search_transactions`: what one search lists, one call can mark. A month's
statement fits, and so does the answer in what a client takes.

**Each once.** The same id twice is refused. Two equal payments on a
statement matched to one transaction is the likely cause; taking it as one
would leave the other uncleared, and say that all were done.

**Each says its day and amount,** and none is changed if one of them has
another by now (`changed-since`). That is what a statement's line has, so it
catches a line matched to the wrong transaction. The other update tools ask
for all six fields because a change there can lose any of them. Here nothing
can be lost: the state has two values, and the reverse call puts it back. So
a payee or a note that changed since doesn't matter, and a dozen
transactions stay readable for whoever allows the call.

**A split's amount is its whole's,** which `search_transactions` gives on
each part as `split.amount`, read from the whole and not added up. A search
by category, or a page's end, may list one part alone, and Actual stores
parts that don't add up. Another amount is refused with a reason of its own
that says where the right one is: a part's amount given by mistake is not a
change in the budget, and reading it again would give the same part.

**The day and amount are checked first, also for one that is so already.**
Otherwise a wrong id would be answered as done. A repeat isn't harmed, as
marking changes neither.

**One that is so already is left alone,** reconciled or in a closed account
too, and doesn't fail the call. Each has `changed` in the answer, which for
two values also says what it was. A repeat finds them all so, and sends
nothing.

**Refused, all of them, with each one's place in the list and the reason:**

| the transaction | |
| --- | --- |
| plain, off budget, or a starting balance | marked |
| either side of a transfer | marked, that side alone |
| the whole of a split (`split.id`) | marked with its parts |
| a part of a split | refused: give the whole |
| reconciled, or a split with such a part | refused: the person unlocks it in Actual |
| in a closed account | refused, as in 0028 |
| unknown, or deleted | refused, each said apart |

Leaving out the reconciled ones, as the app does, would be a call that says
yes and did less.

**Every one is checked before any is written,** then all go in one message
and one sync. If any can't be read back after that, the whole call is
`write-unconfirmed`: the same call again says which are so.

**The log** has one `write` line with the ids of those changed, a split by
its whole. An unconfirmed one has every id asked for. Neither says cleared
or uncleared.

## To confirm

| # | choice | to change it |
| --- | --- | --- |
| 1 | **The name,** and the rule for a field of several. | `docs/tool-names.md`, `src/tools/tool-names.test.ts`, the tool's module |
| 2 | **One state per call.** | the tool's `input`, `ClearedChange` in `src/actual/types.ts` |
| 3 | **At most 100.** | `MAX_CLEARED` in `src/actual/cleared-rules.ts` |
| 4 | **The same id twice** is refused, not taken as one. | `checkList` there |
| 5 | **What each says:** its day and amount, not its payee nor its account. | `ClearedTarget`, `refusalOf` there |
| 6 | **Transfers:** one side at a time, as in Actual; both sides are two entries of the list. | `src/actual/change-kinds/set-cleared.ts` |
| 7 | **Starting balances** can be marked, though no other tool changes one but for its notes and category. | `refusalOf` |
| 8 | **Closed accounts:** refused. | `refusalOf` |

## Alternatives

- **`update_transaction_cleared`, for one.** It fits the rule as it was, and
  asks a person to allow a dozen calls.
- **Ids alone.** Shorter, but whoever is asked to allow the call sees only
  codes, and a wrong id would be marked unseen.
- **All six fields of each.** A hundred names and notes to compare, for a
  change that can lose none of them.
- **Marking those that can be, and saying which couldn't.** The user decided
  against it: a statement half marked is harder to put right than one not
  marked.

## Consequences

- Every answer with a part of a split has the whole's amount too. It is on
  each part, so its description says not to add it up.
- A refusal can be long, as it names each transaction refused. The answer to
  this change alone may give a reason of 1,500 characters (`maxReason` of its
  kind); any other error from a worker keeps the limit of 300.
