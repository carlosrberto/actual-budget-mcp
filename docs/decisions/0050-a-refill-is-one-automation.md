# 0050. A refill is one automation, which Actual stores as two

Date: 2026-12-30
Status: accepted; the user asked for the kind in issue #51 and confirmed the
choices below on the same day. Refines
[0046](0046-automations-are-worked-out-by-actual-in-a-copy.md)

## Context

"Fill groceries up to 600 every month" asks for what is missing: 600 less what
was left over from the month before. None of the kinds made here did that.

Read in Actual 26.12.0 (loot-core's
`src/server/budget/category-template-context.ts`, bundled in `@actual-app/api`'s
`dist/index.js`, and the app's `components/budget/goals/`), and tried against a
real server:

- **It is two templates in the category's list.** A `limit` has the amount, for
  a day, a week or the month, and `hold`. A `refill` has a priority and no
  amount. The app shows each as an automation of its own. Their places in the
  list don't matter.
- **A category takes one limit,** separate or inside a `simple`, `periodic` or
  `remainder` template. With two, nothing in the category is worked out.
- **The limit caps the whole category.** With a refill the category reaches it,
  so the others only share in the amount. Once the leftover reaches it, no
  template runs.
- **What is over it** is taken out, by a budgeted amount below 0, or stays if
  `hold` is true. The dry run then gives the category -50 and every template 0.
- **A limit by the week** is the amount times the weeks, counted from `start`,
  that fall in the month. In a month before `start` it is 0. Without `start` the
  whole category is an error.
- **The leftover** is 0 for income, and in a tracking budget for a category that
  doesn't roll over.

## Decision

**`create_budget_automation` makes one kind more, `refill-up-to`,** and the other
tools handle it. There is no new tool.

**To whoever calls, the pair is one automation:** one id, one amount, created and
deleted whole. `src/actual/automation-list.ts` turns the stored list into
automations and back, and is the only module that knows of pairs.

- **The id is made from all that is stored of both,** so it changes when either
  does. The ids of the others, and of a limit or a refill alone, are made as
  0046 says.
- **It stands where the refill is** in the category's order, as the refill is
  what budgets and has the priority. Deleting it takes both out and leaves the
  rest of the list as it is stored.
- **Its part of the category's amount is what the others don't have.** So the
  parts add up also when money is taken out, which Actual gives to no template.
- **A list with one of the two is never a finished change.** A repeat finds the
  whole pair, or none of it, or is `changed-since`.
- **Deleting a second limit or refill can leave a pair.** Its repeat is known by
  the ids that the two had apart.

**A pair is one limit and one refill with nothing in them that isn't known
here,** by 0046's rule that a field more may change what it budgets. Any other
is shown as its templates, each as it is stored.

**What it does is said before a yes:** the preview has Actual's own amount, below
0 when money is taken out, and the descriptions say that the limit caps the
category and when the leftover isn't counted.

## The choices

Confirmed by the user on 2026-12-30.

| # | choice | to change it |
| --- | --- | --- |
| 1 | **The field is `unit`,** as in `fixed-amount`, and not `period`. | `src/tools/automation-line.ts` |
| 2 | **One by the week that takes out what is over can't start after this month.** Applied to an earlier month, it would take out all that was left over. | `checkTerms` in `src/actual/automation-rules.ts` |
| 3 | **A category with a refill and no limit is refused,** as one with a limit is. | `checkRoom` there |
| 4 | **A pair is exactly one separate limit, by the month or the week, and one refill.** Anything else made in Actual is listed as its templates. | `pairIn` in `src/actual/automation-list.ts`, `refillTerms` in `src/actual/automation-terms.ts` |
| 5 | **Income is refused:** it has no leftover. | `newStored` in `src/actual/automation-rules.ts` |
| 6 | **A category with other automations is accepted,** and the tool says what the limit does to them. | `src/tools/automation-line.ts` |

`keepExcess`, Actual's `hold`, is true unless the call says otherwise: applying
never takes money out of a category that nobody asked to empty. Actual's own form
starts with it off.

## Alternatives

- **Two kinds, a limit and a refill,** as Actual has them. The caller would make
  two changes, and a category would have one without the other in between.
- **A `simple` template with a limit inside,** which budgets the same in one
  template. The app has no form for it: its editor takes a `simple` template for
  a fixed amount, without the limit (`getInitialState`, `reducer.ts`).
- **Showing a pair as its two templates.** The parts would be 0 and 0 when 50 is
  taken out, and deleting one would leave a category with a limit alone.

## Consequences

- A category with a pair has one automation fewer here than in Actual's app.
- Deleting a pair and creating it again is how its amount is changed, as with the
  other kinds.
- A limit alone that takes money out is listed with a part of 0, while its
  category is below 0.
- `src/actual/automation-engine.test.ts` and
  `test/e2e/automations-contract.test.ts` fail when an update of Actual changes
  how a limit or a refill is stored or worked out.
