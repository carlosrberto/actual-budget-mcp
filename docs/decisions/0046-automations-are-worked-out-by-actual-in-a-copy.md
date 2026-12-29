# 0046. Budget automations are worked out by Actual, in a copy that is thrown away

Date: 2026-12-29
Status: accepted; that there are four tools, which kinds are made here, and
the rules a change keeps, were set by the user in issue #47; the choices under
"To confirm" were taken while building. Adds a verb to
[0018](0018-a-tool-is-named-verb-first.md), and three tools to
[0019](0019-writes-are-off-and-one-at-a-time.md)

## Context

A budget automation (a *goal template*, in Actual's older words) says what a
category should get: 400 a month, 1200 by December, enough for the rent. It
doesn't run by itself. Someone applies the automations to a month, and Actual
then budgets the money. Actual calls the feature experimental, and its API
documents almost none of it.

Read in Actual 26.12.0 (loot-core's `src/server/budget/goal-template.ts`,
`category-template-context.ts` and `template-notes.ts`, bundled in
`@actual-app/api`'s `dist/index.js`, and the app's `components/budget/goals/`),
and tried against a real server:

**Where they are.** Each category has one list, JSON text in its `goal_def`.
`template_settings.source` says whose it is: `ui`, the app's form, or `notes`,
lines such as `#template 400` in the category's notes, which Actual reads again
each time it applies. An automation in the list has no id, and its amount is in
units of the currency.

**Saving** (`budget/set-category-automations`) replaces the whole list with the
one it is given, marks it `ui`, and checks nothing. From then on the lines in
the notes are ignored. It budgets nothing.

**Working out one category** (`budget/dry-run-category-template`) takes any
list, saved or not, and writes nothing. It counts no other category, nor
whether there is money for it.

**Applying** (`budget/apply-multiple-templates`):

- first writes, for *every* category of the budget with such notes, what it
  read in them (`storeNoteTemplates`): changes in categories nobody named;
- then works the named ones out together, lower priorities first and, within
  one, in the budget's order. What they have budgeted now counts as money to
  share again. Priority 0 is budgeted even with no money left; any other gets
  what there is. So categories previewed one at a time add up to more than
  Actual gives them together when money is short;
- applies none if one of them can't be worked out: a schedule that was
  deleted, or two that save by a date or cover a schedule with different
  priorities;
- in a tracking budget, may give more the second time. What income categories
  are to bring counts only from their turn on, so a category before them gets
  nothing the first time and its amount the next;
- given no category, applies all of them;
- still budgets for a schedule that is completed, though the app warns of it and
  doesn't offer one for a new automation. The answer says so
  (`scheduleCompleted`).

**The setting.** The app shows automations only with two experimental features
on (*Goal templates* and, within it, *Budget automations UI*). The library
looks at neither: everything here works with them off, and the app then shows
the amounts budgeted and no automation.

## Decision

**Four tools:** `list_budget_automations`, `create_budget_automation`,
`delete_budget_automation` and `apply_budget_automations`.

**`apply` is a verb:** it budgets what the automations of the named categories
ask for. It is Actual's own word for it, and `update` would hide that the
amounts aren't in the call.

**Applying is done in two copies of the budget.** Actual applies in the first,
which is never sent; what it gave each named category is read there. Those
amounts, and nothing else, are then set in a second copy, by the change that
`update_budget_month_amounts` makes
([0038](0038-budgeted-amounts-are-set-or-moved-by-what-they-are-now.md)). So the
numbers are Actual's, priorities and money left included, and nothing of a
category that the call doesn't name can leave.

```mermaid
flowchart TD
    A["the call: a month, and each category<br/>with what it has budgeted now"] --> B["first copy: Actual applies them together"]
    B --> C["the named categories' amounts are read,<br/>and the copy is thrown away"]
    C --> D{"has every category<br/>what the call says?"}
    D -- yes --> E["second copy: only those amounts are set,<br/>sent, and read again"]
    D -- no --> F{"has every one<br/>its new amount?"}
    F -- yes --> G["answer: nothing changed"]
    F -- no --> S["changed-since<br/>nothing sent"]
    E --> H["answer: before and after"]
```

A copy that was tried in is spent: the adapter refuses whatever is asked of it
afterwards.

**All as the call says, or all done.** Setting amounts takes a list that is
half done and finishes it. Here that would be wrong: in a tracking budget, a
repeat after a lost answer would find new amounts, and set them. So unless
every category has the amount the call says, or every one its new amount, the
call is refused.

**A list is replaced only by one who knows it.** Creating and deleting say the
ids of all the automations the category has, in order. The list must be so, or
be as the call leaves it, which is a repeat: `changed: false`, nothing sent.
Any other is `changed-since`. An id is made here from all that is stored of the
automation, so it changes when the automation does. The rest of the list is
written back as it was read, kinds and fields this server doesn't know
included.

There is no request key: an automation has no place for one that Actual would
leave alone. That makes `create_budget_automation` the one tool that only adds
and is repeated by an expected state. By mistake in another budget of the same
person, it adds there if that budget has a category of that name with the same
list, as two with none: what 0038 accepted for amounts of 0.

**Made here:** a fixed amount (`periodic`), saving by a date (`by`) and covering
a schedule (`schedule`), stored with the fields the app's form gives them. One
that has any other field is shown as it is stored, as a field more may change
what it budgets.

**Refused:**

| | |
| --- | --- |
| creating or deleting where the notes have `#template`, `#goal` or `#cleanup` lines: Actual would stop reading them. The person moves them in Actual | `invalid-request` |
| income in an envelope budget, which has nothing to budget | `invalid-request` |
| a schedule that is over, has no name or no amount, or whose money goes the other way | `invalid-request` |
| saving by a month that has passed; an amount of 0 | `invalid-request` |
| the very same automation twice in a category | `invalid-request` |
| applying a category that has none, or that Actual can't work out | `invalid-request` |
| another list, or another amount, than the call says | `changed-since` |

**What the person sees before a yes** is `list_budget_automations`: with
`tryNew`, what one would budget if it were created; with `categories`, what
applying those together would leave, and how much each would be short.

**An update of Actual that breaks this must be seen.** Two sets of tests say
what changed: `src/actual/automation-engine.test.ts` reads the library's text
(the commands, the types the engine runs, the shape that is saved), and
`test/e2e/automations-contract.test.ts` asks the real Actual for the exact
amount of each kind, and compares what is stored byte for byte.

## To confirm

| # | choice | to change it |
| --- | --- | --- |
| 1 | **The names,** and the verb `apply`. | `docs/tool-names.md`, `src/tools/tool-names.test.ts` |
| 2 | **The preview is in the tool that lists,** and not a tool of its own. | `src/tools/list-budget-automations.ts` |
| 3 | **Only amounts are written when applying.** Actual also records the goal of each category in that month, which colors its balance; here that is set for the current month, when an automation is created or deleted. | `src/tools/apply-budget-automations.ts` |
| 4 | **A category whose automations are lines in its notes can be applied,** and only not changed. | `checkApplying` in `src/actual/automation-rules.ts` |
| 5 | **No request key for creating,** but the list there is. | `checkAddition` there |
| 6 | **A new one has the app's own priority, 1,** or that of those it must share one with; the call can't choose. | `newStored` there |
| 7 | **It works with the feature off in Actual,** and each answer says whether the app shows it (`shownInActual`). | `src/actual/automations.ts` |
| 8 | **Saving early for spending, and adjusting a schedule's amount,** which the app's forms offer, are left to Actual. | `src/actual/automation-terms.ts` |
| 9 | **The guide's limit is 2,750 characters,** for the two lines about these tools: with what comes before, still under the 4,096 that Claude Code reads. | `src/tools/guide.test.ts` |

## Alternatives

- **Applying in the copy that is sent,** as the app does. It sends what
  `storeNoteTemplates` wrote in other categories.
- **Refusing to apply when another category has such notes.** Safe, and useless
  to whoever keeps some in notes.
- **Working the amounts out here,** or adding up previews of each category. It
  would be a second engine, wrong whenever money is short.
- **`api.applyCategoryTemplate`,** which is documented, for one category at a
  time. It also writes in the others, and gives the first more than its share.
- **Turning the feature on in Actual** when one is created. It changes a setting
  that nobody asked about.

## Consequences

- Applying downloads the budget twice, so it takes about twice as long as
  setting an amount.
- Between the two copies someone may add income or spending. The amounts are
  then those of a moment before, as if applied then.
- Covering a schedule depends on the day it is worked out and on its payments,
  so the same month can ask for another amount later.
- Two equal automations in a category share an id; deleting it removes one.
- These are messages of the library, not functions it documents, for a feature
  that Actual may change or drop.
