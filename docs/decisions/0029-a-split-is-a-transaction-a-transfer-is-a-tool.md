# 0029. A split is made with `create_transaction`, a transfer with a tool of its own

Date: 2026-12-22
Status: accepted; the choices under "To confirm" were taken with the user
away, and wait for them. Adds to
[0019](0019-writes-are-off-and-one-at-a-time.md) and
[0028](0028-update-and-delete-one-plain-transaction.md)

## Context

A payment divided among categories, and money moved between two of the
person's accounts, are each one thing to a person and several rows to
Actual. Read in `@actual-app/api` 26.12.0 (loot-core, bundled in its
`dist/index.js`; paths are Actual's, at the tag `v26.12.0`):

**A split** is a whole (`is_parent`) and its parts (`is_child`,
`parent_id`).

- `addTransactions` takes `subtransactions` and makes the rows with
  `makeSplitTransaction` (`server/accounts/sync.ts`): each part gets the
  whole's account, day, payee and cleared state (`makeChild`,
  `shared/transactions.ts`), and a `sort_order` of 0, -1, -2.
- Parts that don't add up are stored all the same, the difference in the
  whole's `error` (`recalculateSplit`).
- The whole has no category (`batchUpdateTransactions`,
  `server/transactions/index.ts`).

**A transfer** is two rows with opposite amounts that name each other in
`transfer_id`. The payee of each is the one that stands for the other
account (`payees.transfer_acct`).

- With `runTransfers`, Actual makes the second row from the first
  (`addTransfer`, `server/transactions/transfer.ts`): the same day and
  notes, not cleared, an id of its own choosing, after running the
  person's rules on it. Without it, which is `addTransactions`' default in
  the API, the first row is left alone: half a transfer.
- A category is cleared on both sides when both accounts are on budget, or
  both off (`clearCategory`). Otherwise it belongs to the on-budget side
  (Actual's docs, "Transfer Categories").

## Decision

**A split is `create_transaction` with `splits`.** It is one payment, in
one account, on one day, to one payee, checked for a duplicate by its
whole, with one request key. Only the category differs: each part has its
own instead. A `create_split` would repeat every other argument.

**A transfer is `create_transfer`.** It changes two accounts, has no payee
and no direction, and "a name says all that the tool can touch"
([tool names](../tool-names.md)). An account's payee given to
`create_transaction` is refused, so half a transfer can't be made.

**The rows are written as Actual would write them,** all in one
`transactions-batch-update` with `runTransfers: false`, so they go in one
sync. Their ids are made from the request key, the parts' and the other
side's too. A repeat then finds them all, and compares them all. Letting
Actual make the other side would give it an id nobody can find again, and
run rules on it (0019: rules aren't run).

**What is refused:**

- a split whose parts don't add up to the amount exactly, one with fewer
  than two parts, a part of 0 or without a category, a category for the
  whole besides, and so any split off budget;
- a transfer from an account to itself, to or from a closed one, and a
  category on one between two on-budget or two off-budget accounts;
- a likely duplicate of a transfer: **either** account has a transaction
  on that day with that amount, whoever its payee is. A side that came with
  a bank import has the bank's text as its payee, never the other account,
  so comparing payees would miss the usual case.

## To confirm

| # | choice | to change it |
| --- | --- | --- |
| 1 | **Shape:** `splits` on `create_transaction`, and a `create_transfer` tool. | `src/tools/create-transaction.ts`, `src/tools/create-transfer.ts` |
| 2 | **Parts go the same way as the whole:** no refund inside a purchase. | `partsOf` in `src/tools/create-transaction.ts` |
| 3 | **Parts:** 2 to 30, each with a category; the same one twice is allowed. The payee is the whole's. | the same |
| 4 | **A transfer's duplicate** is looked for by day and amount alone, on both accounts, on that same day only. | `checkTransferDuplicate` in `src/tools/create-transfer.ts` |
| 5 | **A transfer's category is optional** where Actual keeps one; left out, its on-budget side is uncategorized. | `checkNewTransfer` in `src/actual/transfer-rules.ts` |
| 6 | **`cleared`** is one answer for both sides, and no by default. | `src/tools/create-transfer.ts` |
| 7 | **Neither can be corrected here** but for a part's payee, notes and category: 0028 refuses to update or delete a transfer or a split. | 0028, 1 and 2 |

## Alternatives

- **A transfer as an option of `create_transaction`** (`transferTo`
  instead of `payee`). A client that allows that tool would then have
  allowed changes to a second account, and `direction` would say twice
  which way the money goes.
- **`api.addTransactions`.** It runs the person's rules, which can change
  what was asked (0019).
- **Fixing parts that don't add up,** by giving the difference to one. It
  would save an amount nobody said.

## Consequences

- The log's `write` line names the two sides of a transfer, and the whole
  of a split: its parts are found from it.
- Two transactions already in the budget can't be linked into a transfer
  here; Actual's app does that.
