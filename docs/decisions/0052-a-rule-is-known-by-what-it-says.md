# 0052. A rule is known by what it says

Date: 2026-12-30
Status: accepted; the tools and their rules were set by the user in issue #54, and
the choices confirmed by them on 2026-12-30. Adds tools to
[0019](0019-writes-are-off-and-one-at-a-time.md)

## Context

Read in Actual 26.12.0 (loot-core's `src/server/rules/` and
`src/server/transactions/transaction-rules.ts`, bundled in `@actual-app/api`'s
`dist/index.js`, and desktop-client's `RuleEditor.tsx`), and tried against a real
server:

- **A rule has no name:** it is an id, a stage, conditions, whether all or any of
  them must hold, and actions.
- **They run on new transactions,** imported or typed in: by stage, then from the
  least particular to the most, then by id, which is random. Each sees what those
  before it set, so of two with the same conditions that set one thing, which
  wins is chance. A list counts as less particular than a value, so of a payee
  and a list of that one payee, the first wins.
- **An amount has a sign:** money in is above 0, and money out below. Less than 50
  is then also all that is spent.
- **A text that a transaction doesn't have is read as empty.** To be the empty
  text is to have none, as the bank's text for a payee in all that is typed in by
  hand. Not to be it is to have some.
- **A list of one payee is that payee,** but for "none of": a transaction with no
  payee is not that payee, and still isn't none of them. A category is the same.
- **Adding** (`rule-add`) answers the id it makes. It checks the kind of each
  value, and neither that an id is of something nor that the rule isn't there
  already.
- **Changing** (`rule-update`) takes the whole rule, and a schedule's too.
- **Deleting** (`rule-delete`) answers false for a schedule's, and marks any
  other as deleted.
- **A rule can say much more** than the tools here write: split a transaction,
  delete it, set a field by a template or a formula, match a regular expression,
  tags or a date.
- **A condition that looks for text in a payee** looks in its id, so it matches
  nothing. What the bank wrote is another field.
- **Setting the payee of an account** makes a transaction half a transfer.
- **A rule that can make a payee** turns the filling in off for every new
  transaction ([0037](0037-rules-fill-in-what-is-left-empty.md)).
- Actual makes and changes rules by itself, when the person categorizes in its
  app.

## Decision

**Four tools:** `list_rules`, `create_rule`, `update_rule` and `delete_rule`.

**Each rule has a line,** such as `If payee is "Bakery": set the category to
"Food".` The person reads it, and `update_rule` and `delete_rule` take it as
`current`: what the client shows before a change then says which rule it is, where
an id says nothing. No two rules that differ have the same line. A name that
several things have goes with its id, cents are written even if the budget hides
them, and a long text or list is cut and ends in a mark of the whole. An amount
with no direction has its sign and says which way the money goes, as in `amount is
less than +$50.00 (any money out, or money in of less than $50.00)`.

**One that says more than the tools write is read-only,** the whole of it. It is
listed, with the rest in Actual's own words, and can be deleted, but is never
written: something would be lost. A schedule's rule isn't deleted either.

**Updating replaces parts:** the conditions, the actions, how the conditions join
and the stage, each whole. What isn't given is written back as Actual had it,
with what these tools don't show.

**What a rule names must be there,** in the parts a call gives. A payee it sets
isn't an account's. A text it asks for isn't empty: only "is not" takes that. A
rule made in Actual with one is listed, and its other parts can be changed. So can
those of a rule with decimals that the budget's currency hasn't, and the call can
give them back as they were.

**A rule is the same as another** if it has the same stage, conditions, in any
order and with text in any case, as Actual compares it, and actions in the same
order. A list of one is its value. Then:

```mermaid
flowchart TD
    A["create_rule"] --> B{"does a rule<br/>say the same?"}
    B -- yes --> C["created: false,<br/>with that rule"]
    B -- no --> D{"has one the same conditions,<br/>and sets the same thing?"}
    D -- yes --> E["refused: change that one"]
    D -- no --> F["added, sent, and read again"]
```

`update_rule` refuses to make a rule the same as another, or to disagree with
one, in the same way. For that, "none of" a list of one is "is not" too, though
they differ on what has no payee or category: on all the rest they would disagree.

**What this check doesn't see** is conditions that overlap and aren't the same: a
payee and an account, two ranges of amounts, a text and a part of it, a list and
one of its values. Both rules then run on some transactions, and the last one
wins. That is also how a person makes an exception to a rule, so it isn't refused.

**A rule that replaces a payee says what it may stop.** The rules for the payee it
replaces, unless they run at an earlier stage, may see the new one instead: a
category isn't set, or a payment isn't linked to its schedule, which then may add
it again. It isn't refused, as cleaning up payees is what such rules are for. The
answer lists them (`mayStop`), and a repeat does too. One that finds the payee by
what the bank wrote names none, and nothing is said of it.

**What can't be told apart:**

| the call | what happens |
| --- | --- |
| `create_rule`, repeated | the first one's rule: `created: false` |
| `create_rule`, for a rule that the person or Actual had made | the same answer: the rule is there, as was asked |
| `create_rule`, repeated after that rule was changed or deleted | added again, or refused if the changed one disagrees with it |
| `update_rule`, repeated | `changed: false`, whatever `current` says |
| `update_rule`, with the id of another rule | `changed-since`, as its line is another |
| the same, when that other rule has all that is asked already | `changed: false`, about that other one: its line isn't `current`, and the output says to compare them |
| `delete_rule`, repeated, or with the id of a rule deleted before | `deleted: false` |
| a misspelled payee, account or category | `not-found`, with close names |

**An update of Actual that breaks this must be seen.**
`test/e2e/rules-contract.test.ts` asks the real Actual for each of the behaviours
above, those that are only why something is refused included.

## Confirmed

By the user, on 2026-12-30:

| # | choice | instead |
| --- | --- | --- |
| 1 | **No request key:** a rule is known by being the same. | A key, as for a transaction: it has no id that could be made from one. |
| 2 | **`update_rule` is marked destructive,** as every update. | |
| 3 | **Conditions with a regular expression or tags are read-only.** | Writing them too. |
| 4 | **`current` is the rule's line,** as `list_rules` gives it. | Its parts, which a read-only rule doesn't have; or a code, which tells the person nothing. |
| 5 | **Two rules that disagree are refused,** when they have the same conditions and stage and set the same thing. | Adding it, with a warning in the answer. |
| 6 | **A rule can't set an account's payee,** though Actual can. | Allowing it, to make transfers of imported payments. |
| 7 | **Conditions that an account is on or off budget are read-only,** and so are dates and the cleared state. | Writing them too. |
| 8 | **A read-only rule can be deleted,** if it is no schedule's. It can't be made again from here, and the output says so. | Refusing it. |
| 9 | **The guide's limit is 3,250 characters,** for the lines about these tools; [0053](0053-payees-are-merged-by-how-many-transactions-move.md) adds one. | Fewer words about others. |

## Alternatives

- **Changing the parts that can be written of a rule with others.** The person
  would be shown half of what they are changing.
- **Giving the parts of a rule in Actual's own form,** all of them. A model would
  write formulas and templates that nobody checked, and that can make payees.
- **Running a new rule over the transactions there are.** It is a change of many
  of them, for a tool of its own if it is ever asked for.

## Consequences

- A rule's line changes when something it names is renamed, so a call with the
  old one is `changed-since`: look again.
- A rule that Actual itself can't read isn't listed, and never runs.
- What a rule says goes to the AI company when it is listed.
