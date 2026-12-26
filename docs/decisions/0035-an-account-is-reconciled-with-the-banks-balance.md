# 0035. An account is reconciled by a verb of its own, with the bank's balance and the number to lock

Date: 2026-12-26
Status: accepted; the two tools, the balance compared, no adjustment, the
number in the call, and saving nothing when either differs were decided by
the user on 2026-12-26; the choices under "To confirm" were confirmed by the
user on 2026-12-26, the first as an exception to refusing a number that is
out of date. Adds a verb to [0018](0018-a-tool-is-named-verb-first.md), and two
tools to [0019](0019-writes-are-off-and-one-at-a-time.md) and
[0033](0033-several-are-marked-cleared-in-one-call.md)

## Context

Once a bank's balance and an account's cleared transactions agree, a person
locks those transactions, so that a later mistake in them is noticed. Only
Actual's app can unlock one, and one at a time.

Read in Actual 26.12.0 (loot-core, bundled in `@actual-app/api`'s
`dist/index.js`; the app and the server in the repository
`actualbudget/actual`, at the tag `v26.12.0`):

**The app does it in its client;** the API has no call for it
(`packages/desktop-client/src/accounts/reconciliation.ts`):

- the cleared balance is the sum of every cleared transaction of the
  account, whatever its date, a split by its whole's own amount
  (`getClearedBalance`);
- when it equals the balance typed in, every cleared, unreconciled
  transaction gets `reconciled` (`finishReconciliation`,
  `lockTransactions`);
- then the account's `last_reconciled` is set to the time in milliseconds, as
  text, also when the balances differ and nothing was locked
  (`onDoneReconciling`, `components/accounts/Account.tsx`).

**Splits.** A part takes `cleared` and `reconciled` from its whole
(`makeChild`, `shared/transactions.ts`).

**The date** is left out of `api.getAccounts` (`accountModel.toExternal`).
AQL's `accounts` table has it. The message `account-update` sets it, and
writes no other field (`updateAccount`, `server/accounts/app.ts`).

**The locks and the date are two messages,** each written in the copy in a
database transaction of its own. What matters is how they leave:

- a sync sends every message made since the last sync (`getMessagesSince`,
  `_fullSync`), in one request while they are under 4 MiB
  (`splitIntoSyncBatches`);
- Actual's server stores a request's messages in one transaction
  (`addMessages`, `packages/sync-server/src/sync-simple.js`);
- the library plans a sync of its own a second after a message
  (`scheduleFullSync`). Here it holds no session until the change is
  delivered, so such a sync is refused.

`api.batchBudgetUpdates` would put both in one database transaction, but it
resolves before they are written, and a failure then is lost.

## Decision

**Two tools.** `get_account_reconciliation` reads: the cleared and uncleared
balances, how many transactions reconciling would lock, when the account was
last reconciled and, given the bank's balance, the difference.
`reconcile_account` locks them and sets the date.

**`reconcile` is a verb.** It changes several fields of many rows and one of
the account, only together: not `update_<thing>_<field>`, and
`update_account` would promise its name too. It takes one thing, and its
hints are those of a change that replaces something.

**The balance is the current one,** as in the app: every cleared transaction
counts, whatever its date. There is no statement date.

**The call says the bank's balance and the number to lock.** The first is
what makes reconciling true. The second is what the person agreed to: a
transaction cleared since, with another that cancels it out, would leave the
balance as it was. If either isn't so, nothing is saved, the date included,
and the refusal has both balances, the difference, both numbers and the last
date. That differs from the app on purpose: a date set without anything
matching says something that isn't true.

**A split counts as one,** as a bank statement and the app's list show it,
and is locked with all its parts. A part stored as uncleared in a cleared
split becomes cleared too, as in the app: a split is locked with every part
in its whole's state. A part stored with another account than its whole's
refuses the call, as no row of another account is ever written. The refusal
names the split by its day, amount and id, as the app shows such a part under
its whole like any other; any edit of the split there puts it right
(`makeChild`).

**A split locked already is left alone,** also when a part of it isn't. The
app looks for rows to lock with their splits (`splits: "grouped"`), so there
such a part brings its split in and is locked. Here a split is its whole: it
isn't counted as one to lock, since the person would be asked to agree to
locking what their list shows as locked. Only data written past the app can be
so, and it changes no balance.

**The bank's balance comes from the person,** or their statement. Copied from
the cleared balance it would match by itself, and lock what nobody compared
with the bank. The server can't tell where it came from, so the parameter,
both tools and the instructions say never to copy it, and to ask for it.

**The bank's balance is text with a sign,** `"1250.00"` or `"-87.50"`, in the
currency's units as every amount a tool is given, but with no `direction`: a
balance has none. Money owed is negative, as Actual has it. A card's
statement shows it without a sign, so the description says so, and a refusal
where only the sign differs says that. Decimals of a currency that has none
are refused, as in every other amount: shown rounded, the difference would be
wrong. So an account in yen whose cleared balance has a fraction, should one
ever have it, can't be reconciled here.

**No adjustment.** A difference is most often a payment missing, wrong or not
marked. If the person agrees to an adjustment, it is a cleared transaction
made with `create_transaction`, then the account is read and reconciled. The
description and the server's instructions say so.

**Both reach Actual, or neither.** The date and the locks are both in the copy
before the one sync that sends them; if the second can't be written, nothing
is sent. A change that wouldn't fit one request (about 24,000 rows) is
refused.

**A repeat finds nothing left to lock,** and is answered, not refused, with
`changed: false` and what is there. Actual keeps nothing of who reconciled an
account or how many it locked, so a repeat can't be told for certain from a
number that is out of date. What decides:

| to lock now | the balance is the bank's | |
| --- | --- | --- |
| the number asked | yes | reconciled |
| 0, but more were asked | yes | `changed: false`, for any number up to as many as are locked, if there is a last date; nothing is written |
| any other number | yes | refused (`changed-since`) |
| any | no | refused (`balances-differ`) |

So once nothing is left to lock and the balance is the bank's, the number
hardly matters: any up to as many as the account has locked is answered, and
nothing is written. After an account's first reconciling, that is nearly any
number, and it is no evidence of a first call: one that is merely out of date
gets the same answer, with a date that may be long past. This is an exception,
confirmed by the user, to the rule that a number out of date is refused. The
account is as the call wanted it, whoever did it: the balance is the bank's,
and nothing cleared is left unlocked. The date in the answer says when it was
reconciled. With no date, or fewer locked than asked, no first call can have
landed, and it is refused. A repeat after someone cleared one more is refused
by the last two rows, and the refusal has the date, which tells whether the
first landed.

**The answer says whether the account still matches,** in `matchesBank`, always
there. The sync that sends the change also brings what others changed
meanwhile, so the answer compares the cleared balance after it with the
bank's, and the client is told to say so when they differ.

**With nothing to lock and 0 asked, only the date is set:** the person checked
the balance again. Each such call sets it again, so `idempotentHint` is
false. Repeating it is still safe.

**Off-budget accounts can be reconciled, closed ones not,** as nothing changes
a closed account (0028).

**The log's `write` line has the account's id alone,** also when it isn't
confirmed. A first reconciling can lock years of transactions, and a line with
each would be thousands of ids long.

## To confirm

| # | choice | to change it |
| --- | --- | --- |
| 1 | **Once nothing is left to lock** and the balance is the bank's, any number up to as many as are locked is answered with `changed: false`, not refused. | `checkReconcile` in `src/actual/reconcile-rules.ts` |
| 2 | **The balance is signed text,** not cents nor a direction. | `src/tools/account-standing.ts` |
| 3 | **`idempotentHint` is false,** for the date alone. | the tool's module |
| 4 | **The log** has the account's id, not those of what was locked. | `touched` in `src/actual/change-kinds/reconcile-account.ts` |
| 5 | **A part marked otherwise than its whole** takes the whole's state; one in another account refuses the call. | `rowsToLock` in `src/actual/reconcile-rules.ts` |
| 6 | **A new error code,** `balances-differ`. | `src/actual/errors.ts` |

## Alternatives

- **`update_account_reconciliation`.** It fits the rule as it was, and reads
  as if a value were being set.
- **A field on `list_accounts`.** Every listing would read every account's
  rows for a question about one.
- **A request key, or the last date in the call,** to tell a repeat for
  certain. Actual has nowhere to keep a key, and the date is one more thing
  to copy, for a difference that writes nothing.
- **An adjustment in the same call,** as the app offers. The person would
  agree to a transaction they haven't seen.

## Consequences

- Between the check and the save, about a second, someone may clear or change
  a transaction in Actual. What was checked is locked, so one marked uncleared
  in that second ends up locked and uncleared. The answer has the balance as
  it is after, and `matchesBank`.
- There is no undo here. The answer has the date as it was before.
- An error's reason can hold balances of the person's own account. It reaches
  their client alone: the log has its code.
