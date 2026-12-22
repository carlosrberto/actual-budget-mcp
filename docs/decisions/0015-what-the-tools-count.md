# 0015. Tools give Actual's own numbers, define spending once, and say what they left out

Date: 2026-12-22
Status: accepted

## Context

Phase 8 adds nine read-only tools over the same budget. Clients come to
rely on their names, arguments and answers, and people act on their
numbers, so both are costly to change later. Actual's own pages don't
always agree with each other: its budget page, its spending report and
its net worth report each count transfers, hidden categories and future
rows their own way (read at 26.12.0; the places are cited in the code).

## Decision

**A number that Actual shows is Actual's.** `get_budget_month`,
`list_budget_months` and `get_category_trend` answer the budget page's
own cells; they add nothing up from rows. `get_net_worth` follows
Actual's net worth report: every account, off-budget and closed too; a month counts
everything dated in it, later days too; a transfer whose sides have
different dates counts on the later one. Its `change` is over all the
months listed, the first one's own change in it, so it differs from the
report's headline, which is the last month less the first.

**Spending is defined once** (`src/tools/spending.ts`): the rows of
on-budget accounts, splits as their parts, refunds taken off, that are
not in an income category, not a starting balance, not money in with no
category, and not a transfer. A transfer counts only when it has a
category and its other account is off budget, as on the budget page.
This differs from Actual's spending report in three cases: there, a
transfer between on-budget accounts shows up when its two sides fall in
different periods, and an uncategorized transfer off budget counts, and
so does an uncategorized deposit, so a salary just imported would hide a
month's spending. Here all three are in `leftOut`, with their amounts.

**An average says what it is the average of.** `get_category_trend` averages
from the month of the category's first transaction to the last month
that is over. Actual's budget starts three months before the first
transaction, and those empty months would lower it.

**Amounts keep Actual's sign**: money out is negative, everywhere.

**Every answer says what it left out**, how many, how much where that is
known, and why. Hidden categories are left out of lists, never out of
spending.

**An account, category or payee is named by id or by exact name**, in any
case. A name that matches nothing, or more than one, is an error that
doesn't repeat it; never a guess, never an empty answer.

**Long lists are cut, totals are not.** `limit` and `offset`, with
`nextOffset` in the answer. Not a cursor: every call reads the budget
afresh, so there is nothing for one to hold on to. The largest page
stays under 30,000 characters on the test budgets: clients cut or refuse
large answers, and MCP asks for each to be sent as text and as
structured content. So a transaction names its account, payee and
category without their ids, except a name that several share, which
comes with the id that says which one it is.

**Ranges have defaults a question implies**: the current month, whole, for
spending; twelve months up to this one for anything by month, sixty at
most. `search_transactions` has none, so it finds what is there.

**A schedule is reported, never acted on.** Its status is what the app
would show after moving paid ones on, worked out in the answer only
(0004). Missed payments are apart from the totals: a payment made but
never linked to its schedule looks missed. Transfers, schedules of
closed accounts and those with no amount are in no total either.

## Alternatives

- **Copy Actual's spending report exactly**, transfers included. One
  payment to a credit card on the last day of a month would then read as
  spending.
- **Flip the sign of spending**, so it reads as a positive number. A
  refund and a payment would then differ from the same rows in
  `search_transactions` and in Actual.
- **Match a name loosely** (part of it, or the nearest). A wrong match
  gives a confident answer about something else.

## Consequences

- An answer can be checked against the page of Actual it mirrors, and
  the end-to-end tests pin each to answers worked out by hand.
- A sum of `search_transactions` is not spending; its description says
  so, and points to `get_spending_summary`.
- Changing one of these is a breaking change for clients. So is a change
  in how Actual computes a page, which these tools then follow.
- "Today" is the server's day, in its time zone (`TZ` in a container),
  not the person's. Per-person time zones would be a new setting.
