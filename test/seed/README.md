# The seed budget

The end-to-end budgets are invented, and their right answers are known.
Between them they have these cases, each a way a report can go wrong. A
budget's file says which it has, by number. Check each behaviour against
Actual's source at the pinned version before relying on it.

1. Amounts with float traps (19.99, 8.115), and a budget in a currency
   with no decimals (JPY), to pin how amounts are scaled.
2. A split purchase across two categories, one of which has no other
   transactions that month, so losing split children loses a category.
3. A refund in a spending category, and a reimbursement that makes a
   category's net positive for the month.
4. A transfer between two on-budget accounts, created with both sides
   (`runTransfers: true`): neither side is spending.
5. A categorized transfer from an on-budget to an off-budget account:
   spending in its category.
6. An off-budget account with its own activity: out of spending, in net
   worth.
7. A closed account with history in a past month: counted then, absent
   from current accounts.
8. A deleted account whose transactions remain.
9. Starting balances on each account: not income, not uncategorized.
10. An income category inside a spending group (income is the
    category's flag), created with the flag set explicitly.
11. A hidden category with spending, a hidden group, an empty group.
12. Uncategorized rows: a real expense (must be found) next to a
    transfer, a split parent, a starting balance and an off-budget row
    (must not be).
13. Budget months: at least three months budgeted, an overspent
    category, carryover on for one category, an amount held for next
    month, income received.
14. Uncleared and reconciled rows in one account, so "all" and "cleared
    only" differ by a known amount.
15. A future-dated transaction and a scheduled future payment, so
    "balance now" and "including scheduled" differ by a known amount.
16. Schedules: monthly posted this month, monthly due but not posted,
    an amount range, weekly, one-off, completed.
17. Transactions on the first and last day of a month (a 30-day month
    and February): a range ending on day B excludes B+1.
18. Size: thousands of transactions, to check limits, paging and totals
    over every match. "Today" is frozen in the tests.

A new case gets a number here, its rows in a budget's file, and its answer
worked out by hand next to them, never by code. The budgets that the tests
change are in [test/README.md](../README.md), each with the file that may
change it.
