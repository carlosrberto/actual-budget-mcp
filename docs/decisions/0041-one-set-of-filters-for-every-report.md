# 0041. The report tools share one set of filters, and a filtered total says what it leaves out

Date: 2026-12-28
Status: accepted; what to build was decided by the user on 2026-12-28 (#37).
The choices under "To confirm", taken while building it, were confirmed by
the user on the same day. Adds to
[0015](0015-what-the-tools-count.md)

## Context

"Groceries and eating out per month this year, without the credit card" took
several calls, and the client had to add up their answers. Clients rely on the
names and meanings of arguments, and read every one of them in every
conversation, so they are costly to change and not free to add.

Read in Actual 26.12.0 (`net-worth-spreadsheet.ts`, in
`packages/desktop-client/src/components/reports/spreadsheets/`): the net worth
report computes each account's balance at the end of each month
(`accountBalances`), adds them up, and lists the accounts that aren't at zero
in every month (`hasBalance`).

## Decision

**Four filters, the same in every tool that has them:** `account`,
`category`, `categoryGroup` and `payee`. Each takes one id or exact name, or a
list. `exclude` holds the same four: all but these. They are one module,
`src/tools/filters.ts`. `get_spending_summary` and `search_transactions` have
them.

- Any value of a filter matches, and every filter given must. `category` and
  `categoryGroup` choose categories together, so "Groceries, and all of Home"
  is one call.
- `exclude` wins, so a group can be asked for without one of its categories.
- Excluding a category leaves in what has no category, and excluding a payee
  what has no payee.
- A split is filtered by its parts, as it is counted.
- A name that matches nothing, or several, fails the whole call, wherever it
  is in a list. So does a thing both asked for and excluded, and so do groups
  with no category, or with every one excluded: the answer would be nothing,
  for a reason nobody sees.
- How many a list takes, and that it isn't empty, is checked in the code and not
  said in the schema, where each filter would repeat it to every client.

**A filtered answer says so.** `filters` has what was applied, by id and name,
and is absent when there is none. In `get_spending_summary`, `leftOut` starts
with the spending the filters left out: with `total`, it is the unfiltered
total. Its other entries, such as income and transfers, count only what the
filters let through.

**By month is an option of the summary,** `byMonth`, next to `groupBy`: each
month's total, and each line's months. Without days it covers a year, as
everything by month does.

**Several categories are one trend each, and one of all together.** With one
category the answer is as it is for one. With several, `categories` has each
one's, and the fields outside are the sum. `budgeted` and `balance` are left
out of the sum when a category has none, as income has none in an envelope
budget: a sum of the rest would look whole. It takes fifteen at most, about
what fits in an answer over a year.

**An account's balance over time is `byAccount` in `get_net_worth`.** The
numbers are the report's own, and they add up to its net worth, a transfer
that takes days counted on its later one. There is no account filter: the net
worth of some accounts isn't net worth.

**An answer by month is at most 40,000 characters,** all of it counted: 0015
holds a page of a list to less, but a year of thirty categories takes more, and
Claude Code gives the model up to 50,000. Lines of spending past that are cut and said in `leftOut`. Accounts and categories can't be cut
without the sum looking wrong, so the call is refused, and says to ask for
fewer months.

## To confirm

| # | choice | to change it |
| --- | --- | --- |
| 1 | **`category` and `categoryGroup` add up,** though other filters narrow each other. | `categoryIds` in `src/tools/filters.ts` |
| 2 | **Filters that can only answer nothing are refused:** asked for and excluded, or groups left with no category. | `checkApart` in the same file |
| 3 | **Income and transfers outside the filters are not mentioned** in `leftOut`: only spending is. | `describeSpending` in `src/tools/get-spending-summary.ts` |
| 4 | **`byMonth` covers a year** unless given days, where the summary covers a month. | `monthlyRange` in `src/tools/periods.ts` |

## Alternatives

- **A parameter per exclusion** (`excludeAccount`, and three more). Eight
  names at the top level, for the same thing.
- **A list of conditions,** as Actual's reports have. It can say anything, and
  a client has to learn it before it can say "without the credit card".
- **A tool for account balances.** One more name and schema in every
  conversation, for numbers `get_net_worth` already computes.
- **`groupBy: "month"`.** It gives a month's total or a category's, not both.

## Consequences

- A new report takes the same filters by spreading `filterInput`, and answers
  with `appliedFiltersSchema`.
- `category` is optional in the answer of `get_category_trend`: a client that
  asks for several has to read `categories`.
- The two filtered tools' input schemas are about 1,800 characters longer
  together, and their output schemas about 3,700.
