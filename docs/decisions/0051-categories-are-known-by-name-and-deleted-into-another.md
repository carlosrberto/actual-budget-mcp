# 0051. Categories are known by their name, and deleted into another

Date: 2026-12-30
Status: accepted; the tools and their rules were set by the user in issue #54,
and the choices under "Confirmed" were confirmed by the user on 2026-12-30. Adds
tools to [0019](0019-writes-are-off-and-one-at-a-time.md). Refines
[0038](0038-budgeted-amounts-are-set-or-moved-by-what-they-are-now.md): an
error may have names of the budget, when a name in the call matches none

## Context

Read in Actual 26.12.0 (loot-core's `src/server/budget/app.ts` and `base.ts`,
`src/server/db/index.ts` and `sort.ts`, bundled in `@actual-app/api`'s
`dist/index.js`), and tried against a real server:

- **Creating** (`category-create`) takes no id and answers the one it made. It
  puts the category first in its group. It doesn't take the group's income
  flag: a category made without it in the income group is a spending one there.
  It refuses a name that the group has, comparing upper case as SQLite does,
  which knows the letters of ASCII alone.
- **Changing** (`category-update`) and **moving** (`category-move`) check
  nothing: two of one name in a group, or a spending category among the income
  ones, are saved.
- **Moving** puts it before a target, or at the end for none or for one that
  isn't in the group. If two neighbours have the same number as their place, it
  can end up on the wrong side of one of them; the same move again puts it
  right, as the first made room.
- **Deleting** (`category-delete`) takes a `transferId`. The transactions keep
  the deleted category's id, and a table (`category_mapping`) says which one
  has them now; rules are read through it too. What was budgeted in every month
  there is is added to the other's, for spending alone: income's is lost.
  Actual doesn't wait for those amounts to be written, but all are in the one
  batch that is saved and sent.
- **Groups** have commands of the same kind. A new one is last. Creating and
  renaming refuse a name that another group has, again for ASCII alone. Deleting
  one deletes the categories in it. Income's is shown after the others wherever
  it is, and the app has no way to hide it, nor to make another.
- A rule can have a group in a condition. Nothing changes it when the group is
  deleted, and it then matches nothing.
- **What doesn't go to the other:** the notes, the automations, and whether it
  rolls its overspending over.
- An automation that budgets a percentage of an income category finds it by id
  or by name, upper and lower case the same. Without it, Actual works out none of
  that category's automations. Renaming the income changes no automation: one
  with its name finds it no more, and one with its id does.

## Decision

**Six tools:** `create_category`, `update_category` and `delete_category`, and
the same three for a `category_group`. Renaming, hiding, showing, moving to
another group and changing its place are one tool, as what each changes is the
category itself. `update_category_group` changes a group; which group a category
is in is `update_category`'s, and each description says so.

**A category is known by its name in its group,** so creating takes no
`requestKey`. Two of one name in a group are never made, hidden ones counted,
upper and lower case the same in any alphabet. A repeat finds the first by that
very name, and answers `created: false` and where it is. A group is known in the
same way in the whole budget.

**A place is said by what is next to it:** `"start"`, `"end"`, `{"before": …}`
or `{"after": …}`. Never by a number, which another person's change would make
another place. After moving, the order is read in the copy, and nothing is sent
if it isn't the one asked for.

**Changing and deleting say what the category is now** (`current`: its name, its
group, and whether it is hidden). If it is something else, it is
`changed-since`. If all that is asked is so already, nothing is sent.

**A repeated rename is found by the new name,** as nothing has the old one by
then: in the group it was to be in, and hidden or not as the call leaves it. Not
everything can be told apart:

| the call | what happens |
| --- | --- |
| by id | always the right one |
| a repeat | found by its new name: `changed: false`, `foundByNewName: true` |
| a misspelled name, and no other has the new name | `not-found`, with close names |
| a misspelled name, and one that has the new name doesn't fit what the call leaves | `not-found`, with close names |
| a misspelled name in `category`, and another one in `current` | `not-found`, with close names |
| a name misspelled in `category` and in `current` alike, and one that has the new name fits | as a repeat: `changed: false`, `foundByNewName: true`, about that other one |

The last is the same call, word for word, that a repeat would be, and the budget
is the same too: only whoever called knows if it was the first. So the answer
says how it was found (`foundByNewName`), and what follows from it: with no equal
call before, the name was misspelled, nothing was changed, and the person is
asked. The server keeps no memory of the renames it made, which a restart would
lose, and a true repeat with it.

A group is found again in the same way, by its new name in the whole budget.

**Renaming income says what it stops.** It isn't refused: the answer counts the
automations that have its old name (`automationsStopped`), its own included, and
a repeat counts them again, as the first answer may have been lost.

**A category that has anything is deleted only into another.** Transactions, an
amount budgeted in any month, or a rule or schedule naming it: any of them needs
`transferTo`. The refusal says how much there is, and that hiding keeps it all.

```mermaid
flowchart TD
    A["delete_category"] --> B{"is it what the<br/>call says?"}
    B -- "deleted already" --> G["answer: nothing done"]
    B -- no --> C["changed-since"]
    B -- yes --> D{"has it transactions, budgeted<br/>amounts or rules?"}
    D -- "yes, and no transferTo" --> E["refused, with how many,<br/>and that hiding keeps them"]
    D -- "no, or transferTo is given" --> F{"has it automations?"}
    F -- "yes, and the call<br/>doesn't say they can go" --> H["refused, with how many"]
    F -- "no, or it does" --> I["deleted in the copy; each month's<br/>amounts are checked there"]
    I -- "one is missing" --> J["nothing sent"]
    I -- "all are there" --> K["sent, and read again"]
```

**Only an empty group is deleted,** hidden categories counted: what each of its
categories has is a question of its own, which `delete_category` asks.

**Refused,** all as `invalid-request`:

- moving, or giving what it has, between spending and income;
- deleting income with an amount budgeted in a tracking budget, until it is 0;
- deleting or hiding the income group;
- deleting a group that a rule has in a condition;
- deleting income that another category's automation takes a percentage of.

**A name that matches nothing gets suggestions.** The error of any tool that
takes a name lists up to five close ones, leaving emojis, case and accents
aside, and picks none. "Delivery" doesn't find "🛵 Delivery" by itself: the
person says which. Those names are in the answer to the call, never in the log,
which has the error's code.

**An update of Actual that breaks this must be seen.**
`test/e2e/categories-contract.test.ts` asks the real Actual for each of the
behaviours above.

## Confirmed

By the user, on 2026-12-30:

| # | choice |
| --- | --- |
| 1 | **No `move_category`, nor one for groups:** the place, and a category's group, are fields of the updates. |
| 2 | **No request key:** a category is known by its name in its group, and a group by its name. |
| 3 | **Every update is marked destructive,** as for the other tools. |
| 4 | **A rule or a schedule that names it needs `transferTo` too,** with no transaction at all. |
| 5 | **Automations are lost only if the call says so** (`deleteAutomations`). |
| 6 | **Income with budgeted amounts, in a tracking budget, isn't deleted:** set them to 0 first. |
| 7 | **Income that another category's automation takes a percentage of isn't deleted:** the automation is changed in Actual first. Renaming it is allowed, and the answer says how many automations stop. |
| 8 | **The answer has the deleted category's notes,** as nothing in Actual shows them any more. |
| 9 | **A repeat of creating is told by the very name and by whether it is hidden.** The same name in another case, or hidden when the call says it isn't, is refused as taken. |
| 10 | **`position` isn't part of `current`:** someone else's reordering doesn't stop a change. |
| 11 | **The guide's limit is 3,050 characters,** for the line about these tools. |
| 12 | **A group that a rule has in a condition isn't deleted:** the rule is changed in Actual first. |
| 13 | **The income group can be renamed, and not hidden,** as in Actual's app. |

## Alternatives

- **Deleting a category as Actual's API does,** with no transfer: its
  transactions become uncategorized in every report, and its budgeted amounts
  vanish from past months.
- **Refusing to rename income that automations name.** The person may want the
  name all the same, and can't change those automations from here.
- **Taking the closest name.** With "Gifts" and "🎁 Gifts" it would be a guess
  about what to delete.
- **A tool for each thing that changes.** Five more names to choose among, and
  several calls for one move with a new name.

## Consequences

- With `transferTo`, past months change: the other category has both amounts,
  and To Budget may be another where one of the two rolled overspending over.
- A category deleted can't be brought back, nor told apart from the other's
  transactions afterwards.
- An amount budgeted in a month that Actual hasn't made yet, which no page
  shows, doesn't go to the other, and isn't counted.
- Moving and changing are messages of the library that its API doesn't document.
