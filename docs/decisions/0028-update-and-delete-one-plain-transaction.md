# 0028. A transaction is updated or deleted whole, only when plain, and only as the call says it is

Date: 2026-12-22
Status: accepted; the choices under "To confirm" were taken with the user
away, and wait for them. Adds two tools to
[0019](0019-writes-are-off-and-one-at-a-time.md), whose rules hold for
both

## Context

`update_transaction` and `delete_transaction` can lose what nobody
mentioned: a note, a payee, a payment. Actual does what it is told to a
row, whatever that does to the rows around it. Read in `@actual-app/api`
26.12.0 (loot-core, bundled in its `dist/index.js`; paths are Actual's, at
the tag `v26.12.0`):

**A deleted transaction can't be recovered in Actual.**

- A delete sets `tombstone` on the row (`delete_`, `server/db/index.ts`).
  The row stays in the budget's file, and nothing in Actual's app lists it
  or brings it back.
- Undo is a list in the memory of the process that made the change
  (`MESSAGE_HISTORY`, `server/undo.ts`). Here that is a worker which has
  exited, so no app can undo it.
- Resetting sync removes such rows for good (`resetSync`,
  `DELETE FROM transactions WHERE tombstone = 1`).
- An import can add the payment again: by default a transaction with the
  imported id of a deleted one is new (`matchTransactions`,
  `sync-reimport-deleted-<account>`).
- A payment its schedule posted by itself can be posted again: with no
  transaction left for the day, the schedule is due or missed
  (`advanceSchedulesService`, `server/schedules/app.ts`).

**Splits.**

- Deleting the whole deletes its parts (`idsWithChildren`,
  `server/transactions/index.ts`).
- Deleting a part, or changing its amount, leaves a split that doesn't
  add up: Actual stores the difference in the whole's `error`
  (`recalculateSplit`, `shared/transactions.ts`), or stores nothing when
  the row is written directly.
- A part has the account, the day and the cleared state of its whole:
  Actual's own edit copies them over (`makeChild`). A part written
  directly with another day keeps it, and disagrees with its whole.
- `makeChild` starts from `amount: 0`, so a part handed to
  `updateTransaction` (`shared/transactions.ts`) without its amount
  becomes 0. `api.updateTransaction` avoids it by merging the stored row
  first; `transactions-batch-update` stores the given fields alone.

**Transfers.**

- With `runTransfers` (on by default), deleting one side deletes the
  other, or unlinks it if it is a part of a split (`removeTransfer`,
  `server/transactions/transfer.ts`). Without, the other side stays,
  pointing to a deleted row.
- An update of one side rewrites the other's account, payee, notes and
  amount, not its day (`updateTransfer`). Another payee deletes the other
  side.

**Reconciled and cleared.** Actual's server code checks neither. Its app
asks first before it deletes a reconciled transaction, or changes its
amount, payee, account or day; not its notes
(`desktop-client/.../TransactionsTable.tsx`,
`useTransactionBatchActions.ts`). It asks nothing for a cleared one.

**Off budget.** A category is dropped without a word when a row moves to
an off-budget account (`batchUpdateTransactions`).

## Decision

**The call says the whole transaction as it is now:** account, day,
amount, payee, category and notes, as `search_transactions` gives them. If
any differs from the budget, nothing is changed (`changed-since`). So
nothing is lost that the call didn't name, and the call itself has what it
takes to put it back. No state in the server, and no second call.

**Only what differs is written,** with `transactions-batch-update` and
`runTransfers: false`: the given fields of that one row. A part's amount
can't become 0, as it is never sent.

**What would touch another row is refused,** not repaired:

| the transaction | `update_transaction` | `delete_transaction` |
| --- | --- | --- |
| plain, cleared or not | account, day, amount, payee, notes | yes |
| a part of a split | payee and notes | refused |
| the whole of a split | refused | refused |
| either side of a transfer | refused | refused |
| reconciled, or an account's starting balance | notes | refused |
| in a closed account | refused | refused |

A change to a closed account, to a payee that stands for an account, or
of a categorized transaction to an off-budget account is refused too. The
day, the amount and a new payee follow the rules of `create_transaction`.

**A repeat finds it done.** An update whose every field is already so, or
a delete of a row already deleted, sends nothing and says so. That is
what makes repeating after `write-unconfirmed` safe. A delete counts as
done only once the row is gone from the copy that Actual confirmed.

**The answer has the transaction as it was,** and, for an update, as it is.

**The log's `write` line has `before`:** the ids of the account, payee
and category that were replaced or removed. The amount, the day and the
notes that were there are not ids, and aren't logged (docs/privacy.md).

**The server's instructions say which tool is for what,** from
`src/tools/guide.ts`. A line is given only to someone who has every tool it
names.

## To confirm

| # | choice | to change it |
| --- | --- | --- |
| 1 | **Transfers:** neither tool touches one. Actual could change or delete both sides at once, but that is two transactions, one of them in an account the call didn't name. | `checkPlain` in `src/actual/edit-rules.ts`, `runTransfers` in `src/actual/changes.ts` |
| 2 | **Splits:** only a part's payee, notes and category can be changed; a split is deleted in Actual. The read tools don't show the whole, so a call couldn't say what it removes. | the same |
| 3 | **Reconciled:** only the notes (and the category, with its own tool) can be changed. The person unlocks it in Actual first. | `checkUnlocked` in `src/actual/edit-rules.ts` |
| 4 | **Starting balances:** treated as reconciled. | the same |
| 5 | **Closed accounts:** nothing in one is changed or deleted, notes included. | `checkOpen` in `src/actual/edit-rules.ts` |
| 6 | **What the call must say:** all six fields, for both tools. | `currentSchema` in `src/tools/current-transaction.ts` |
| 7 | **No restore tool.** A deleted transaction is added again with `create_transaction`, from the answer; it is another one to Actual, without its imported id, and its schedule is looked for again (0030). | a tool that clears `tombstone` |
| 8 | **Cleared** can't be changed by either tool. | a field, or `update_transaction_cleared` |
| 9 | **The log** has the ids of what was replaced, not its values. | `before` in `src/tools/define-change.ts` |
| 10 | **A likely duplicate** made by an update isn't looked for. | `checkDuplicate` in `src/tools/create-transaction.ts` |

## Alternatives

- **Naming only the fields that change.** Shorter, but a delete loses all
  of them, and an update of a stale row would go through when another
  field had changed.
- **A preview, then a token to confirm it.** Rejected in 0019, for the
  same reasons.
- **A hash of the row as its version,** given by `search_transactions`.
  Shorter still, but the person who is asked to allow the call would see
  a code instead of what is about to be deleted.
- **`api.updateTransaction` and `api.deleteTransaction`.** They run
  transfers and rewrite the rest of a split, so one call could change
  several rows.

## Consequences

- The question a client asks before a delete shows what is deleted.
- An answer to `search_transactions` is needed before either tool.
- A person with an imported transaction deleted here may see it come back
  with the next import, as after a delete in Actual's app.
- Moving an imported transaction to another account has the same effect:
  imports look for it in the account they are for (`matchTransactions`).
