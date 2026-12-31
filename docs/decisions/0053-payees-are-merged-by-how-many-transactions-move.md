# 0053. Payees are merged by how many transactions move

Date: 2026-12-30
Status: accepted; the tool, its count and its verb were set by the user in issue
#54, and the choices confirmed by them on 2026-12-30. Refines
[0018](0018-a-tool-is-named-verb-first.md) with a verb, and adds a tool to
[0019](0019-writes-are-off-and-one-at-a-time.md)

## Context

Read in Actual 26.12.0 (`mergePayees`, loot-core's `src/server/db/index.ts`,
bundled in `@actual-app/api`'s `dist/index.js`), and tried against a real server:

- **A merge writes no transaction.** Each payee has a row in `payee_mapping`,
  which a merge points to the payee kept, with the rows of those merged into it
  before. Then it deletes the payee. Transactions, rules and schedules are read
  through that table, so all of them show the one kept.
- **It is one batch,** so all of it lands or none.
- **It says nothing when it does nothing.** If the payee to keep stands for an
  account, nothing is merged. Those to merge that stand for one are left out. An
  id of no payee makes it fail.
- **What is in the payee's own row stays there,** with the deleted one: whether
  it is a favorite, and whether Actual learns categories from it. So do the
  places saved for it.
- **Two rules become one payee's.** If they set different categories, the last one
  that Actual runs wins, by an order that nobody chose
  ([0052](0052-a-rule-is-known-by-what-it-says.md)). A rule for a list of both has
  a list of the one kept, twice.
- **An import looks for a payee by name among those there are,** so a bank that
  sends the name of a merged one makes it again.
- **The mapping can't be read** by the queries that Actual's API offers: a payee
  that was merged looks the same as one that was deleted.

## Decision

**`merge_payees` takes the payee to keep, those to merge and
`transactionCount`,** how many transactions will move. The person is shown that
number, from `search_transactions`, so it is counted in the same way: each part
of a split, and never its whole.

```mermaid
flowchart TD
    A["the call: one to keep, those to merge,<br/>how many transactions move"] --> B{"does one stand<br/>for an account?"}
    B -- yes --> R["refused"]
    B -- no --> C{"are those to merge there?"}
    C -- "none of them" --> D{"has the one kept<br/>as many, or more?"}
    D -- yes --> N["changed: false"]
    D -- no --> S["changed-since"]
    C -- "some of them" --> S
    C -- "all of them" --> E{"do they have<br/>that many?"}
    E -- "no: the error<br/>says how many" --> S
    E -- yes --> F["merged in the copy"]
    F --> G{"has the one kept all of it,<br/>and are the others gone?"}
    G -- no --> X["an error, nothing sent"]
    G -- yes --> H["sent, and read again"]
```

**`merge` is a new verb,** for this tool alone: its noun is plural, and it is
destructive. `update` changes one thing and `delete` removes one; this does both,
to several.

**The answer says what happened elsewhere:** how many transactions each one had,
how many rules and schedules name the kept one now, what was lost with each, and
the rules that set different things since. Those that disagreed before aren't
listed, nor those whose parts `list_rules` doesn't give, which can't be compared,
nor those whose conditions overlap and aren't the same, as in 0052.

**What can't be told apart:**

| the call | what happens |
| --- | --- |
| repeated | `changed: false` |
| with payees that someone deleted, or merged into another | `changed: false` too, if the one to keep has as many transactions; the output says that it can't be known |
| repeated after an import made one of them again | it is there, so the count decides: refused, unless it happens to be the same |
| with a misspelled name that a deleted payee had | that one is found, as in a repeat: `changed: false` if it is the only one, refused if others are there |
| with any other misspelled name | `not-found`, with close names |

**An update of Actual that breaks this must be seen.**
`test/e2e/payees-contract.test.ts` asks the real Actual for each of the behaviours
above, its silences included.

## Confirmed

By the user, on 2026-12-30:

| # | choice | instead |
| --- | --- | --- |
| 1 | **The verb `merge`,** for this tool alone. | `update` or `delete`, which say half of it. |
| 2 | **The call says how many transactions move,** and is refused with the right number. | Merging whatever is there by then. |
| 3 | **Payees that stand for an account are refused.** | Leaving them out in silence, as Actual does. |
| 4 | **Parts of a split are counted, not the split,** as `search_transactions` counts them. | A split as one, as `reconcile_account` does: another number than the one the person can see. |
| 5 | **Rules that disagree since are said, not refused.** | Refusing until one is changed: the person may want the merge first. |
| 6 | **What is lost isn't given to the one kept,** as in Actual's app. | Making it a favorite if one of them was. |
| 7 | **The rule for a name that comes back is offered, not made.** | Making it in the same call: a second change, that nobody was shown. |
| 8 | **Up to 50 payees in a call, and 20 rules in its answer.** | Other limits. |
| 9 | **The guide's limit is 3,350 characters,** for the line about this tool. | No line, which a test refuses. |

## Alternatives

- **Reading the mapping with SQL,** through the library's own database. It would
  tell a merge from a delete, by a door that Actual doesn't document, and which
  can write as well.
- **Changing the payee of each transaction,** which could be undone: thousands of
  changes, and the rules and schedules would stay behind.

## Consequences

- A merge changes reconciled transactions and those of closed accounts: only
  their payee, as in Actual's app.
- What each payee had is in the answer, and nowhere else afterwards.
