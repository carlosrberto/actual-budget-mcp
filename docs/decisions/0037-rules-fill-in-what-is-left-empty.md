# 0037. The person's rules fill in an empty category or notes, and nothing else

Date: 2026-12-28
Status: accepted; that rules fill only what is empty, on by default, with
`applyRules: false` per call, was decided by the user on 2026-12-22 (#20).
The choices under "To confirm" are not confirmed yet; 1 was
decided by the session that leads the work, and is open to change. Supersedes, for
`create_transaction`, what
[0030](0030-a-new-transaction-is-linked-to-its-schedule.md) says of
everything but the schedule, and row 6 of
[0019](0019-writes-are-off-and-one-at-a-time.md)

## Context

A transaction typed in Actual's app gets its category from the person's
rules. One added by `create_transaction` without a category had none, and
the person had to categorize it afterwards. But a rule can do much more than
categorize. Read in `@actual-app/api` 26.12.0 (loot-core, bundled in its
`dist/index.js`; paths are Actual's, at the tag `v26.12.0`):

- **A rule can set** the category, payee, notes, cleared state, account,
  date and amount, split the transaction or delete it
  (`server/rules/action.ts`, `execSplitActions` in `server/rules/rule.ts`).
  An account's payee makes it half a transfer.
- **`addTransactions` keeps all of that** but the account, over what was
  given (`server/accounts/sync.ts`). There is no way to turn it off.
- **The app fills only what is empty** of a transaction being typed in
  (desktop-client's `transactions/table/utils.ts`,
  `shouldApplyRuleChange`), and runs no rule on an edit.
- **The message `rules-run` answers what the rules make of a transaction**
  and saves none (0030). It can make a payee, when a rule sets one by a name
  nobody has.
- **A formula that fails** leaves its field as it was. The error, which may
  quote the budget, stays in the answer's `_ruleErrors`.

## Decision

**`create_transaction` takes from the rules a category and notes, each only
if the call left it out.** What the call gave is never changed: not the
account, date, amount, payee or cleared state, nor a category or notes it
gave.

```mermaid
flowchart TB
    A["a new transaction,<br/>checked"] --> B{"can a rule<br/>make a payee?"}
    B -- yes --> N["no rule is run"]
    B -- no --> R["Actual runs the rules<br/>over it, saving nothing"]
    R --> P{"did they<br/>make a payee?"}
    P -- yes --> X["refused:<br/>nothing sent"]
    P -- no --> D{"did they split it, delete it<br/>or make it a transfer?"}
    D -- yes --> N2["nothing is filled in"]
    D -- no --> C{"an empty category or notes<br/>they set: can the budget hold it?"}
    C -- yes --> F["filled in"]
    C -- no --> L["left out, and named"]
    N --> S["added, sent, read back:<br/>the answer says all of it"]
    N2 --> S
    F --> S
    L --> S
```

- **Nothing is taken from rules that split it, delete it or make it a
  transfer:** what else they set belongs to another transaction than the
  one asked.
- **What counts is where the rules end,** as in Actual's app. They run as a
  chain, so a category can follow from a payee or an amount that an earlier
  rule set, and that isn't saved: a rule sets payee B on payee A, another
  sets a category on payee B, and what is added has payee A with that
  category. The answer names what was left out, and says that this can be.
- **What is filled in is checked again,** as if the call had given it. A
  category that an off-budget account, or the whole of a split, can't have
  is left out.
- **One run serves the schedule too.** Which schedule is linked, and when
  none can be looked for, stays as 0030 says, whatever the filling came to.
- **Updates, deletes and transfers fill in nothing,** and no rule is
  learned.

**The answer says what they did, by field names:** `filledByRules`,
`leftOutOfRules` (what they would have changed too) and `rulesNotUsed` (why
nothing was taken). Never a rule's contents, nor a formula's error.

**A repeat of a request accepts any category and notes where the call left
them out.** Otherwise the same call, repeated after its answer was lost,
would find them filled in and be refused as another transaction. It runs the
rules again, only to say what the first answer did: as filled, what is
stored with the value they give now. Nothing it runs can be sent (0030).

**The filling is a module of its own,** `src/actual/rule-fill.ts`: a plain
function from one transaction, and what the rules made of it, to the
transaction to add and what to say. `src/actual/rules-run.ts` runs them. A
change that asks about several rows (`askRules` in `src/actual/changes.ts`)
reads them once, and may make payees of its own between two rows. Adding
several rows, each with its own schedule, is #36.

**The log says why nothing was taken,** as `rulesNotUsed` on the `write` line:
a fixed word, never what a rule says.

## To confirm

| # | choice | to change it |
| --- | --- | --- |
| 1 | **The end result of the chain** is taken, also when a rule changed something that was given. Decided by the session that leads the work. The other way is to take nothing then. | `fillFromRules` in `src/actual/rule-fill.ts` |
| 2 | **A rule that may make a payee turns the filling off** for every transaction of that budget, and the answer says so, as 0030 does for the link. Refusing is left for a payee made all the same. | `mayMakePayee` and `run` in `src/actual/rules-run.ts` |
| 3 | **`applyRules: false` still links the schedule:** without the link a schedule that posts by itself adds the payment again. | `make` in `src/actual/change-kinds/create-transaction.ts` |
| 4 | **A repeat accepts anything only in the category and notes,** the two that rules may fill in. A payee left out is still compared, and so are the notes of a split's part. | `checkRepeat` in `src/actual/write-rules.ts` |
| 5 | **A split's empty notes are filled in,** those of the whole; its parts keep what the call gave. | `ruledRow` in `src/actual/change-kinds/create-transaction.ts` |
| 6 | **A formula that failed isn't reported:** its field is only missing from what was filled in. | `run` in `src/actual/rules-run.ts` |

## Alternatives

- **`api.addTransactions`,** which keeps all the rules do. It would change
  what was asked, and every check of 0019 with it.
- **Only when a call asks for it.** The model has to know when to, and
  often wouldn't.
- **A setting per person.** One more to explain, and the person can't change
  it in the conversation.
- **A preview, then a call to confirm.** 0019 turned it down: a model can
  confirm its own preview.
- **Filling in part from rules that split or delete it.** Half of what a
  rule means is not what the person meant.

## Consequences

- "What is written is what was asked" (0019) becomes: what was asked is
  never changed, and what was left empty may be filled in by the person's
  own rules.
- A request key used again without the category or the notes it first had is
  answered as a repeat, not refused.
- A template in a rule can write an account's balance in the notes, which
  then reach the AI provider with the answer.
- `rules-run` isn't a documented function (0030). An upgrade that changes it
  fails `test/e2e/writes-user-j.test.ts`, which has a rule for each thing one
  can do.
