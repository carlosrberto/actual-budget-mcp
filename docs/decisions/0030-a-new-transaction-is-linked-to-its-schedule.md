# 0030. A new transaction is linked to the schedule it pays, and takes nothing else from the rules

Date: 2026-12-22
Status: accepted; the choices under "To confirm" were confirmed by the
user on 2026-12-22. Changes one thing in
[0019](0019-writes-are-off-and-one-at-a-time.md), row 6: rules are run,
for the schedule alone. Superseded in part by
[0037](0037-rules-fill-in-what-is-left-empty.md): they also fill in an
empty category or notes of `create_transaction`

## Context

Actual knows that a scheduled payment was made only by a transaction
linked to its schedule. `create_transaction` made no link, so a schedule
that posts by itself added the same payment a second time. Read in
`@actual-app/api` 26.12.0 (loot-core, bundled in its `dist/index.js`; paths
are Actual's, at the tag `v26.12.0`):

- **Paid** means that a transaction with that `schedule` is dated on the
  schedule's next day or after; or up to two days before, unless the day is
  exact or the schedule posts by itself (`getHasTransactionsQuery`,
  `getScheduleOccurrenceMatchStartDate`, `shared/schedules.ts`). Its payee
  and amount aren't looked at.
- **A schedule is a rule** whose conditions are its payee, account, amount
  and day, and whose action is `link-schedule` (`server/schedules/app.ts`).
  Actual's app runs the rules over a transaction being typed in, with the
  message `rules-run`, and fills its empty fields from what comes back, the
  schedule among them (desktop-client's `TransactionList.tsx`,
  `onApplyRules`; `transactions/table/utils.ts`, `shouldApplyRuleChange`).
- **`rules-run` saves no transaction.** The rules of completed schedules
  are left out (`runRules`, `server/transactions/transaction-rules.ts`).
- **It can make a payee,** when a rule sets the payee by a name that no
  payee has (`resolvePayeeNameForRules`, the same file). The next sync
  would send that payee too.
- **`addTransactions` runs the rules before it makes a split**
  (`server/accounts/sync.ts`). A split's whole given to them without its
  parts makes a rule that splits throw (`execSplitActions`,
  `server/rules/rule.ts`).
- **A rule that splits clears the whole's payee** (`splitTransaction`,
  `shared/transactions.ts`). A schedule's rule that comes after it no
  longer matches: Actual itself then finds no schedule.
- **Both sides of a transfer get the schedule** found for either
  (`addTransfer`, `server/transactions/transfer.ts`). The parts of a split
  get none (`makeChild`, `shared/transactions.ts`).

## Decision

**Before it adds a transaction, this server runs `rules-run` on it and
keeps the schedule alone.** On a split, that is the whole, as a plain row;
on a transfer, each side until one has a schedule, which both then get.
Everything else the rules would do (a category, notes, an amount, a split, a delete) is
dropped: what is saved is what was asked, plus the link.

**The answer names the schedule,** read back from the saved row.

**When a rule may make a payee, none is run.** The rules are read first.
If any sets the payee by a name nobody has, or by one it computes, the
transaction is added without looking for a schedule, and the answer says
so (`scheduleNotChecked`). If a payee was made all the same, the call
fails and nothing is sent.

**Rules that fail, or split the transaction before a schedule is found,
cost the link, not the transaction:** it is added as asked, with
`scheduleNotChecked`.

**With no rule that links a schedule there is nothing to find:** no rule is
run, and the answer has no warning, whatever the rules are.

**The log says why** no schedule could be looked for, for whoever runs the
server: `may-make-payee`, `split` or `failed` on the `write` line, never
what the rules said.

**A repeat of a request answers with the stored link,** which isn't
compared: the person may have changed it since. With none, it runs the
rules again, for `scheduleNotChecked` alone, as the first answer may have
been lost; a schedule found only then isn't linked. Nothing the rules leave
in the copy can be sent: the copy has no session outside a change's own
sync (`src/actual/deliver-change.ts`), and takes no change after this.

## To confirm

| # | choice | to change it |
| --- | --- | --- |
| 1 | **Always on:** no argument turns the link off. A wrong one is removed in Actual. | `add` in `src/actual/changes.ts` |
| 2 | **A rule that may make a payee turns the link off** for every transaction of that budget, and the answer says so, rather than refusing to add. | `mayMakePayee` in `src/actual/schedule-link.ts` |
| 3 | **An update doesn't link or unlink,** as in Actual, which runs rules only on a new transaction. | `updateTransaction` in `src/actual/changes.ts` |

## Alternatives

- **Matching the schedules here,** from their payee, account, amount and
  day. It would be a second version of Actual's rules, wrong wherever a
  person has edited a schedule's rule.
- **`api.addTransactions`,** which runs the rules and keeps all they do. It
  can change what was asked (0019).

## Consequences

- `rules-run` is one of the library's own messages, not a documented
  function. An upgrade may change it; the end-to-end test that pays a due
  schedule and then runs Actual's schedules would fail.
- A payment dated before the day of a schedule that posts by itself is
  linked, and still posted on the day: Actual counts only from that day on.
- Each rule sees what the ones before it did, so a schedule may be found on
  a payee or an amount that a rule set, and that isn't saved.
- A repeat speaks of the rules as they are by then, not as they were.
