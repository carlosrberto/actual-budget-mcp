# The tools

You ask in your own words, and your AI client picks the tool. A *tool* is one
thing the server can do for it, such as listing your accounts.

- [What to ask](#what-to-ask)
- [The tools that read](#the-tools-that-read), and
  [those that change a budget](#the-tools-that-change-a-budget)
- [With several budgets](#with-several-budgets)
- [Reading the answers](#reading-the-answers),
  [a bank statement](#a-bank-statement), [filters](#filters) and
  [which day it is](#which-day-it-is)

## What to ask

| you say | what happens |
| --- | --- |
| "What's left for groceries this month?" | the category's balance, with what came from earlier months |
| "How much did I spend on food by month this year, without holidays?" | a total for each month, and what was left out |
| "What do I spend on groceries a month, on average?" | the category month by month, and its average |
| "Who did I pay the most since October?" | spending by payee |
| "How has my net worth changed this year?" | assets, debts and net worth, month by month |
| "What bills are coming up?" | the scheduled payments of the next 30 days |
| "Is there anything without a category?" | those transactions |
| "Check this statement against my checking account." | [each line](#a-bank-statement) matched, missing or doubtful |
| "Does my checking account match the bank? It says 657.30." | the difference, if there is one |

Where [changes are turned on](writes.md), the client should first say what will
change, and wait for your yes:

| you say | what happens |
| --- | --- |
| "I spent 4.20 at Noodle Bar today, with the credit card." | a transaction is added; your rules may give its category |
| "80 at Corner Market yesterday, 60 of it groceries and 20 fun." | one transaction, divided in two |
| "I moved 300 from checking to savings." | a transfer is added, both sides; nothing moves at the bank |
| "The cinema on the 20th isn't groceries, it's fun." | its category is changed |
| "Move 50 from holidays to groceries." | budgeted money is moved, this month |
| "Budget 450 for groceries in January." | the budgeted amount is set |
| "I paid the rent today." | the payment that the rent's schedule expects is added |
| "Skip the gym's next payment." | the schedule's next day is skipped |
| "The gym went up to 45." | the schedule expects 45 from now on |
| "I'll pay 12 a month for music from January, on the 3rd." | a schedule is created |

With [several budgets](#with-several-budgets), say which: "in Household, what's
left for groceries?"

## The tools that read

These change nothing. Amounts are written in the budget's currency,
with Actual's sign: money out is negative. Each answer says what it left
out, and why.

| tool | what it answers |
| --- | --- |
| `list_accounts` | Your accounts, their balances and the totals Actual shows. |
| `get_budget_month` | A month as Actual's budget page shows it: what is left to budget, and each category's budgeted amount, activity and balance. |
| `get_spending_summary` | What was spent in a period, by category, category group, payee or account, and by month too; of everything, or [only some](#filters). |
| `search_transactions` | Transactions by date, account, category, category group, payee, text, size or direction, or those with no category. |
| `list_schedules` | Scheduled payments: when, how much, what is due or missed, and what the next days add up to. |
| `get_category_trend` | One category month by month, with its monthly average, or up to fifteen side by side and all together. |
| `get_net_worth` | Assets, debts and net worth at the end of each month, and each account's balance if asked. |
| `list_categories` | Category groups and their categories. |
| `list_budget_months` | The months the budget has, with each one's totals. |
| `list_payees` | Payees, or those whose name contains some text. |
| `get_account_reconciliation` | Where an account stands against its bank: its cleared and uncleared balances, how many transactions reconciling would lock, and when it was last reconciled. Given the bank's balance, the difference too. |
| `get_statement_comparison` | Up to 100 lines of a bank statement against one account: each line matched, missing or [doubtful](#a-bank-statement), and the account's transactions that no line has. |

## The tools that change a budget

They are there only with [writes on](writes.md):

| tool | what it changes |
| --- | --- |
| `create_transaction` | Adds one transaction to one account, with an existing payee or a new one. One payment can be divided among categories (a split). Your rules in Actual [fill in](writes.md#what-your-rules-fill-in) a category or notes left out. |
| `create_statement_transactions` | Adds to one account up to 100 transactions that a statement has and it hasn't, all of them or none, each cleared. |
| `create_transfer` | Adds a transfer between two of your accounts: both sides, linked. Nothing moves at the bank. |
| `update_transaction_category` | Sets, replaces or clears the category of one transaction, or of one part of a split. |
| `update_transactions_cleared` | Marks up to 100 transactions cleared, or uncleared, in one call: all of them or none. |
| `reconcile_account` | Locks an account's cleared transactions and sets when it was last reconciled, only if they add up to the bank's balance. |
| `update_transaction` | Changes the account, day, amount, payee or notes of one transaction. |
| `delete_transaction` | Deletes one transaction. It can't be brought back. |
| `update_budget_month_amounts` | Sets what is budgeted for up to 100 categories in one month: all of them or none. |
| `move_budgeted_amount` | Moves part of what is budgeted for one category to another in one month, and adds Actual's line about it to the month's notes. |
| `update_transaction_schedule` | Links a transaction that is there to the [schedule](writes.md#schedules) it paid, or unlinks it. |
| `create_schedule_payment` | Adds the transaction that pays a schedule's next day, linked to it: both sides, for a transfer. |
| `update_schedule` | Changes how much a schedule expects, when it falls, or both. |
| `update_schedule_next_date` | Skips the next day of a schedule that repeats. |
| `create_schedule` | Creates a scheduled payment, income or transfer. |

## With several budgets

Someone who has [more than one](principals.md#several-budgets-for-one-person)
gets the same tools, and one more:

| tool | what it answers |
| --- | --- |
| `list_budgets` | Your budgets: each one's name, and whether it can be changed. |

Every other tool then takes `budget`, the name of the one you mean, and says
it in its answer. Say which when you ask: without one the call is refused with
your budgets' names, and your client should ask you. There is no default.

- **A question is about one budget.** For both, the client asks twice.
- **The tools that change a budget** are there if one of yours may be changed.
  For the others they are refused (`writes-off`).
- **Your questions take turns,** whichever budget they are about.

With one budget there is no `list_budgets`, and no tool takes a `budget`.

## Reading the answers

A split is listed as its parts, each with the whole's own amount
(`split.amount`), which is what a bank statement shows.

A transaction linked to a schedule says which one (`schedule`), and a part of a
split says its whole's. One without it is linked to none.

The bank's balance is one you give, from your bank: the client is told never to
take Actual's own. It is the one it has now, not a past statement's: every
cleared transaction counts, whatever its date, as in Actual's app. Money owed
is negative, so a credit card with 87.50 to pay is -87.50. A split counts as
one transaction to lock, however many parts it has.

What is budgeted for a category isn't what it has left: with 0 budgeted, it can
still have money from last month. Both tools that change it take what is
*budgeted* now, and answer with both, before and after, and in an envelope
budget with To Budget too.

A transfer between your accounts is not spending, except one with a
category into an off-budget account. Money in with no category is not
taken off spending either: the answer says how much there is.

## A bank statement

Give the client the statement, as a file or pasted, and ask it to check one
account. It sends the server each line's day and amount, and nothing else:
the bank's text stays with the client, which finds each line again by its
place in the list.

- **A line matches** a transaction with exactly its amount, at most 7 days
  before or after it, as Actual's own import does. A split is matched by its
  whole, as the bank shows it; a transfer by this account's side.
- **A line is doubtful** when it could be more than one transaction, or two
  lines the same one: three equal bus fares, say. The server never picks one;
  the client shows you the group, and you say which is which. It also says
  how many of the group's lines are missing, and how many of its transactions
  are no line's, whichever pairing is true.
- **Money out is negative,** also on a card's statement that prints purchases
  without a sign. When more lines would match the other way round, the answer
  says so (`signsLookReversed`).
- **The account's starting balance** is no line's: it is left out, and the
  answer says so.
- **A longer statement** is compared in parts, each with its own days. A
  transaction dated outside a part's days is marked: the next part may match it
  too.
- **An uncleared transaction near the end** with no line may just not have
  reached the bank yet.

With writes on, the client then adds the missing lines you agree to, in one
call, each cleared ([how](writes.md#a-bank-statement)), marks cleared what
matched, and reconciles the account with the bank's balance.

## Filters

`get_spending_summary` and `search_transactions` take the same filters, so one
question can be "groceries and eating out per month this year, without the
credit card":

```json
{
  "category": ["Groceries", "Eating Out"],
  "exclude": { "account": "Credit Card" },
  "start": "2026-01-01",
  "byMonth": true
}
```

- `account`, `category`, `categoryGroup` and `payee` each take one id or exact
  name, or a list. Any in a list matches, and every filter given must.
- `category` and `categoryGroup` add up: the categories named, and all those of
  the groups.
- `exclude` takes the same four, for all but these, and wins over the others.
  What has no category or payee isn't excluded by one.
- A name that matches nothing, or several, is an error, never ignored. So is
  the same thing asked for and excluded, or a group left with no category.

The answer says which filters were applied, in `filters`. A filtered spending
total comes with the spending the filters left out, first in `leftOut`: the two
add up to all the spending in the period. Income, transfers and the rest of
`leftOut` are then counted only within the filters.

An answer by month can get too long for a client. Spending lines are then cut,
which `leftOut` says; the balances of many accounts, or many categories side by
side, are refused, and asking for fewer months helps.

## Which day it is

**"Today" and "this month" are the server's, not yours.** Run from
Claude Code, the server uses your machine's time zone. In a container it
is UTC unless you set `TZ` (see
[Running it as a container](container.md)). If it isn't yours, then for
some hours a day the server is a day ahead or behind: a payment due today
can read as missed or still to come, and on a month's last evening or
first morning a question without dates is answered for the wrong month.
Over HTTP one time zone serves everyone.
