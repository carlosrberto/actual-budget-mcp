# 0038. Budgeted amounts are set, or moved, from what they are now

Date: 2026-12-28
Status: accepted; setting one or several amounts, moving one, allowing more
than a category has left, and the line in the month's notes were decided by
the user on 2026-12-28; the choices under "To confirm", taken while
building, were confirmed by the user on the same day. Adds a verb to
[0018](0018-a-tool-is-named-verb-first.md), and two tools to
[0019](0019-writes-are-off-and-one-at-a-time.md)

## Context

A person plans a month by giving each category an amount, and changes the
plan by taking from one category for another. The tools could show both and
change neither. Setting an amount twice does no harm; moving one twice does.

Read in Actual 26.12.0 (loot-core's `src/server/budget/actions.ts`, `base.ts`
and `src/server/api.ts`, bundled in `@actual-app/api`'s `dist/index.js`):

**Setting** (`setBudget`) writes the amount of a category's row for a month,
or adds the row. It touches no other field: not the rollover flag, nor what
is held for the next month. **It checks nothing** but that the amount is a
whole number. An income category of an envelope budget gets a row that is
shown nowhere, and a month past the budget's last one is taken, and adds the
months in between.

**Moving** (`transferCategory`) writes both amounts, from those the copy has,
and a line at the end of the month's notes, such as
`- Reassigned 20.00 from Fun → Food on December 28`. The three are in one
`batchMessages`: one database transaction. It has no limit. With the same
category on both sides the second write replaces the first, which adds the
amount to it. The app offers it in an envelope budget; the function works in
a tracking one too. The app's other action, `coverOverspending`, silently
moves less when the source hasn't that much.

**Several messages leave together:** one sync sends every message made since
the last, and Actual's server stores a request in one transaction, as
[0035](0035-an-account-is-reconciled-with-the-banks-balance.md) found for the
locks and the date.

## Decision

**Two tools.** `update_budget_month_amounts` sets what is budgeted for 1 to
100 categories in one month, all or none. `move_budgeted_amount` moves an
amount from one category to another in one month, both sides or neither, with
Actual's own line in the notes.

**`move` is a verb:** it takes an amount from one thing and gives it to
another. `update` would hide that two categories change and that a note is
written, and `create` would promise that nothing is replaced.

**The call says what each category has budgeted now.** Replacing names what
is replaced (0019), and whoever allows the call sees both numbers. It is also
what makes a repeat of a move safe, with nothing stored to know it by:

| `from` has now | `to` has now | |
| --- | --- | --- |
| what the call says | what the call says | moved |
| that less the amount | that and the amount | done already: `changed: false`, nothing sent, no second line |
| anything else | | refused (`changed-since`), with what both have |

The amount is more than 0, so the first two can't both be so. When setting, a
category that has the amount asked for is left alone, whatever the call says
it had; one that has what the call says is set; any other refuses them all.

**Confirmed means that the amounts are there.** The sync that sends a change
also brings what others changed, and Actual keeps the latest write of each
amount: an edit in the app in the same second could win on one side of a move
alone. So the month is read again, and unless every category has its amount
the answer is `write-unconfirmed`. The same call then finds it done, does it,
or is refused with the amounts there are.

**Refused:**

| | |
| --- | --- |
| a month that the budget hasn't | `not-found` |
| a category with no budgeted amount: income, in an envelope budget | `invalid-request` |
| a move from or to income, in either kind of budget | `invalid-request` |
| the same category twice, or on both sides; a move of 0 | `invalid-request` |
| decimals of a currency that has none | `invalid-request` |
| a move that would leave ten billion or more on a side: no later call could say it | `invalid-request` |
| an amount that isn't what the call says | `changed-since` |

**Allowed, and said in the answer:** more than the category has left
(`negative`), a To Budget below 0, a hidden category, an earlier month. Income
has no `negative`: in a tracking budget its balance is what was budgeted less
what came in, so below 0 is more than planned.

**A refusal says the amounts there are,** as the person must see them, and
which category each is of by its place in the call: `categories[3]`, `from`,
`to`. The client knows what it named there. It never has the category's name:
that is the budget's text, and in a refusal a model would read it as the
server's own words. The log has the code alone. A refusal says ten categories
at most and counts the rest: the reason of a worker's error is dropped whole
when it is too long.

**Repeated by mistake in another budget** of the same person
([0036](0036-several-budgets-through-one-connection.md)), a call is refused
there unless that budget has the same categories with the very amounts it says.
What is left of the risk: where it does, the change is made there too. Two
months that nobody planned yet are so, with 0 everywhere, if the categories
have the same names. Naming them by id doesn't rule it out: Actual makes every
budget from one file (`default-db.sqlite`), so the categories that it starts
with, such as Food and Bills, have the same ids in all of them. The answer
names the budget and has the amounts before, to put back.

**The log's `write` line has the ids of the categories changed,** or of all
those asked for when it isn't confirmed; no month and no amount.

## To confirm

| # | choice | to change it |
| --- | --- | --- |
| 1 | **One tool sets one or several,** named `update_budget_month_amounts`: a budget month is the thing, and its amounts the field. | the tool's module |
| 2 | **The verb `move`.** | `docs/tool-names.md`, `src/tools/tool-names.test.ts` |
| 3 | **The present amounts are asked for,** by both tools, and there is no request key. | `src/actual/budget-rules.ts` |
| 4 | **Moves work in a tracking budget,** where the app has no button for it. | `checkMove` there |
| 5 | **To Budget isn't a side of a move:** giving a category money still to budget is setting its amount. | the move's `from` and `to` |
| 6 | **Hidden categories** can be changed; the answer says that they are hidden. | `refusalOf` and `checkMove` there |
| 7 | **Any month the budget has,** past ones too. | `src/actual/change-kinds/` |
| 8 | **At most 100 categories,** and ten said in a refusal. | `MAX_BUDGETED`, `MAX_REFUSED` in `budget-rules.ts` |

## Alternatives

- **A request key for the move,** as a new transaction has. Actual has nowhere
  to keep one but the notes, which the person reads.
- **A move as two amounts set.** It would leave no line in the notes, and ask
  the client to do the sum.
- **`api.batchBudgetUpdates`** for several amounts. It resolves before they are
  written, and loses a failure (0035).

## Consequences

- A repeat moves again if the first call was saved and someone then put both
  amounts back exactly. A second, equal move asked with the old amounts is
  answered `changed: false`: the safe side, and the field's description says
  what to do.
- The month's notes are one text. If someone edits them in the app in the same
  second, the later write wins, as between two devices of Actual's own.
- The line's day is the server's, and its words English. Its amount is always
  written `1,000.50`, also in a budget with another number format or with
  decimals hidden; the currency's code decides the decimals. The app's own is
  the same: it sends the same message and the same code (`mutations.ts`), and
  only its client sets the number format (`setNumberFormat`, `prefsSlice.ts`),
  not the process that writes the line.
- In a currency without decimals, an amount stored with a fraction can't be
  said, so it can't be changed here.
- Both are messages of the library, not functions it documents. The end-to-end
  tests fail if an upgrade changes them.
