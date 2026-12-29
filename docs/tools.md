# What you can ask

You ask in your own words, and your AI app picks the tool. A *tool* is one
thing the server can do for it, such as listing your accounts.

- [What to ask](#what-to-ask)
- [The tools that read](#the-tools-that-read), and
  [those that change a budget](#the-tools-that-change-a-budget)
- [With several budgets](#with-several-budgets)
- [Reading the answers](#reading-the-answers),
  [a bank statement](#a-bank-statement), [filters](#filters) and
  [which day it is](#which-day-it-is)
- [How a change is made](#how-a-change-is-made), and what is refused:
  [transactions](#a-new-transaction-that-looks-like-a-mistake), [transfers and
  reconciling](#transfers-changes-and-reconciling),
  [statements](#adding-what-a-statement-has), [budgeted
  amounts](#budgeted-amounts) and [schedules](#schedules)

## What to ask

Use your own words. These are some, and what each needs:

| you say | what happens |
| --- | --- |
| "How much do I have left for groceries this month?" | the category's balance, with what came from earlier months |
| "Where did most of my money go last month?" | spending by category, the largest first |
| "How much do I usually spend on eating out?" | the category month by month, and its average |
| "Which bills are due in the next two weeks?" | the payments that are due. They have to be schedules in Actual |
| "Here's my bank statement. Is anything missing in Actual?" | [each line](#a-bank-statement) matched, missing or doubtful. Attach the file to the message |
| "How much did we spend on food each month this year, without the holidays?" | a total for each month, and what was left out |
| "Who did I pay the most since October?" | spending by payee |
| "Do I have more than at the start of the year?" | assets, debts and net worth, month by month |
| "Did I forget to categorize anything?" | the transactions with no category |
| "My bank says I have 657.30 in checking. Does Actual agree?" | the difference, if there is one |

Where [changes are turned on](writes.md), the app should first say what will
change, and wait for your yes:

| you say | what happens |
| --- | --- |
| "I spent 24.50 at Corner Market today, on my credit card." | a transaction is added; your rules may give its category |
| "I paid 80 at the supermarket from checking: 60 for groceries and 20 for the house." | one transaction, divided in two |
| "Move 50 from eating out to groceries." | budgeted money is moved, this month |
| "I paid the rent today." | the payment that the rent's schedule expects is added. The rent has to be a schedule in Actual |
| "My gym now costs 45 a month. Update the scheduled payment." | the schedule expects 45 from now on. The gym has to be one |
| "I moved 300 from checking to savings." | a transfer is added, both sides; nothing moves at the bank |
| "The cinema on the 20th was fun, not groceries." | its category is changed |
| "Set 450 for groceries in January." | the budgeted amount is set |
| "Skip the gym's next payment." | the schedule's next day is skipped |
| "From January I'll pay 12 a month for music, on the 3rd." | a schedule is created |

With [several budgets](#with-several-budgets), say which: "in Household, how
much is left for groceries?"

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
| `create_transaction` | Adds one transaction to one account, with an existing payee or a new one. One payment can be divided among categories (a split). Your rules in Actual [fill in](#what-your-rules-fill-in) a category or notes left out. |
| `create_statement_transactions` | Adds to one account up to 100 transactions that a statement has and it hasn't, all of them or none, each cleared. |
| `create_transfer` | Adds a transfer between two of your accounts: both sides, linked. Nothing moves at the bank. |
| `update_transaction_category` | Sets, replaces or clears the category of one transaction, or of one part of a split. |
| `update_transactions_cleared` | Marks up to 100 transactions cleared, or uncleared, in one call: all of them or none. |
| `reconcile_account` | Locks an account's cleared transactions and sets when it was last reconciled, only if they add up to the bank's balance. |
| `update_transaction` | Changes the account, day, amount, payee or notes of one transaction. |
| `delete_transaction` | Deletes one transaction. It can't be brought back. |
| `update_budget_month_amounts` | Sets what is budgeted for up to 100 categories in one month: all of them or none. |
| `move_budgeted_amount` | Moves part of what is budgeted for one category to another in one month, and adds Actual's line about it to the month's notes. |
| `update_transaction_schedule` | Links a transaction that is there to the [schedule](#schedules) it paid, or unlinks it. |
| `create_schedule_payment` | Adds the transaction that pays a schedule's next day, linked to it: both sides, for a transfer. |
| `update_schedule` | Changes how much a schedule expects, when it falls, or both. |
| `update_schedule_next_date` | Skips the next day of a schedule that repeats. |
| `create_schedule` | Creates a scheduled payment, income or transfer. |

## With several budgets

A user who has [more than one](principals.md#several-budgets-for-one-user)
gets the same tools, and one more:

| tool | what it answers |
| --- | --- |
| `list_budgets` | Your budgets: each one's name, and whether it can be changed. |

Every other tool then takes `budget`, the name of the one you mean, and says
it in its answer. Say which when you ask: without one the call is refused with
your budgets' names, and your app should ask you. There is no default.

- **A question is about one budget.** For both, the app asks twice.
- **The tools that change a budget** are there if one of yours may be changed.
  For the others they are refused (`writes-off`).
- **Your questions take turns,** whichever budget they are about.

With one budget there is no `list_budgets`, and no tool takes a `budget`.

## Reading the answers

A split is listed as its parts, each with the whole's own amount
(`split.amount`), which is what a bank statement shows.

A transaction linked to a schedule says which one (`schedule`), and a part of a
split says its whole's. One without it is linked to none.

The bank's balance is one you give, from your bank: the app is told never to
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

Give the app the statement, as a file or pasted, and ask it to check one
account. It sends the server each line's day and amount, and nothing else:
the bank's text stays with the app, which finds each line again by its
place in the list.

- **A line matches** a transaction with exactly its amount, at most 7 days
  before or after it, as Actual's own import does. A split is matched by its
  whole, as the bank shows it; a transfer by this account's side.
- **A line is doubtful** when it could be more than one transaction, or two
  lines the same one: three equal bus fares, say. The server never picks one;
  the app shows you the group, and you say which is which. It also says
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

With writes on, the app then adds the missing lines you agree to, in one
call, each cleared ([how](#adding-what-a-statement-has)), marks cleared what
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

An answer by month can get too long for an app. Spending lines are then cut,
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

## How a change is made

- **Each call makes one change,** and answers only once Actual has it. When it
  can't tell, it says `write-unconfirmed`: asking for the same again never
  adds a second one.
- **A payment that a schedule expects is linked to it,** as in Actual's app,
  so that a schedule that posts by itself doesn't add it again. The answer
  names the schedule.
- **Your rules in Actual fill in a category or notes you left out** of a
  transaction it adds, [and nothing else](#what-your-rules-fill-in). It makes
  no new rule from it.

## A new transaction that looks like a mistake

`create_transaction` refuses:

- **A day more than ten years ago or one year ahead,** often a mistyped
  year. Actual would add every month in between to your budget. A wrong
  year within those limits isn't noticed.
- **A likely duplicate:** the account already has a transaction with that
  day, amount and payee. A split counts as one, by its whole amount. If it
  really is another, say so, and the app can add it.
- **A request key used for something else.** Your app gives each new
  transaction a key, so that a call repeated after a lost answer finds the
  first one. The same key with anything different is refused, also when
  you changed the first one in Actual since. A category or notes that the
  call left out may be any: your rules may have filled them in.
- **A request key used in another of your budgets,** if you have several
  (`request-key-used`): a call repeated with the wrong budget would add it
  twice. The server remembers a user's last 10,000 keys, and only while it
  runs. After that, a repeat in the same budget still finds the first, and one
  in another budget is added.
- **A split whose parts don't add up** to the amount, exactly.

## What your rules fill in

When `create_transaction` is asked for one without a category, or without
notes, your rules in Actual may give them, as when you type it in the app.

- **What was asked is never changed.** A rule that sets the account, day,
  amount, payee or cleared state, or a category or notes that were given,
  doesn't.
- **The answer says it:** what was filled in (`filledByRules`), and the names
  of the fields that your rules would have changed too (`leftOutOfRules`). It
  never says what a rule is.
- **What is filled in can follow from a change that wasn't made.** Your rules
  run one after another, as in the app, and what counts is where they end. If
  one sets another payee, or amount, and a later one gives a category for that
  one, the transaction has the category, and still the payee and the amount you
  asked for. `leftOutOfRules` then names the payee or the amount.
- **Nothing is taken from rules that split the transaction, delete it or make
  it a transfer,** nor when they fail or one of them may make a payee. It is
  added as asked, and the answer says why (`rulesNotUsed`).
- **`may-make-payee` means that one rule turns this off for every
  transaction,** and the link to a schedule too. It is a rule that sets the
  payee by its name (not one picked from the list), to a name that no payee
  has, or by a template or a formula. To bring both back, change that rule in
  Actual to an existing payee. If it sets a fixed name, making a payee with
  that very name does it too.
- **A category that it can't have is left out,** as in an account off budget.
  A split's parts have the categories asked for: only its notes can be filled
  in.
- **To add one without them,** say so: the app sends `applyRules: false`.
  A schedule that it pays is linked all the same.
- **Transfers, updates and deletes** fill in nothing.

## Transfers, changes and reconciling

`create_transfer` refuses the same mistakes as `create_transaction`, and
looks for a likely duplicate on both accounts, by day and amount: one side
may have come with a bank import. To link two transactions that are there
already, use Actual.

`update_transaction` and `delete_transaction` change one row, and only if
it is what the call says it is now: if anything of it changed since, they
refuse (`changed-since`). They also refuse:

- **a transfer,** whose two sides go together, and **a split,** whose parts
  must add up. A part's payee and notes can be changed;
- **a reconciled transaction or a starting balance,** except its notes (its
  category has a tool of its own);
- **anything in a closed account.**

Do those in Actual. A payment whose day, amount or account you change keeps
the schedule it is linked to, or none.

`update_transactions_cleared` marks up to 100 transactions cleared, or
uncleared, in one call, as when you check a bank statement. It is all of
them or none: if one can't be marked, nothing changes, and the answer says
which ones and why. The call says each one's day and amount, and is refused
(`changed-since`) if any has another by now.

- **One that is so already** is left as it is, and the answer says so.
- **A split** is marked as a whole, with its parts, as in Actual's app. A
  part alone is refused. Its amount is the whole's, which a search gives on
  each part.
- **Each side of a transfer** has its own state: marking one leaves the
  other.
- **A reconciled transaction** can't be marked uncleared: unlock it in Actual
  first. One in a **closed account**, or **deleted**, is refused too.

To undo it, ask for the opposite for those that it changed.

`reconcile_account` does what "Lock transactions" does in Actual's app: it
locks every cleared transaction of one account and sets when it was last
reconciled. The call says the bank's current balance and how many
transactions it will lock, which `get_account_reconciliation` gives.

- **Say the balance yourself,** from your bank. The app is told to ask you
  for it, never to take the one Actual has: that always matches, and proves
  nothing.
- **If the cleared balance isn't the bank's, nothing is saved,** the date
  included, and the answer says the difference (`balances-differ`). The same
  if the number to lock is another by now (`changed-since`).
- **It never makes up a difference.** Look first for a payment missing, wrong
  or not marked cleared. If you agree to an adjustment, it is a cleared
  transaction added with `create_transaction`; then reconcile.
- **Money owed is a negative balance,** as on a credit card.
- **A split** counts as one and is locked with all its parts. **One side of a
  transfer** is locked in its own account alone.
- **With nothing to lock,** only the date is set, and repeating the call sets
  it again, also after a lost answer.
- **If someone changes the account in Actual at that moment,** the answer says
  whether it still matches the bank (`matchesBank`).
- **A closed account** is refused. One off budget isn't.
- **Asked again after a lost answer,** it finds nothing left to lock. If the
  balance is still the bank's, it changes nothing and answers `changed: false`,
  with when the account was last reconciled. A call whose number to lock is
  out of date gets the same answer once nothing is left to lock.

To undo it, unlock the transactions in Actual, one at a time.

## Adding what a statement has

`create_statement_transactions` adds to one account the lines of a statement
that `get_statement_comparison` found missing, and you said yes to: up to 100
in one call, all of them or none, each marked cleared. Each takes the same
payee, category and notes as `create_transaction`, and the same signed amount
as the comparison. A payee new to the budget is made once, however many lines
have it; your rules fill in each one's category and notes, and each is linked
to the schedule it pays, if any.

- **Probably there already** (`possible-duplicate`): the account has a
  transaction with that amount within 7 days, reconciled ones and transfers
  too, or an earlier line of the list has its day and amount. That is wider
  than `create_transaction`'s check, as a statement's day is a few days loose.
  It also catches the same statement given again in another conversation. Say
  which ones are others, and the app repeats with `allowDuplicate` on those
  alone.
- **All of them are checked first,** and the refusal names those at fault by
  their place in the list, `transactions[2]`, grouped by why: ten places for
  each reason, and how many more. Nothing is added then, not even a new
  payee.
- **One request key for the whole call.** Asked again after a lost answer, it
  finds all of them and adds nothing. A key that added some of these and not
  others, or one of whose transactions was changed or deleted since, is
  refused.
- **No splits and no transfers:** those are `create_transaction` and
  `create_transfer`, each with `cleared: true`.
- **They are listed in the statement's order,** on a day with several.

A bank file you import into Actual later finds these, and merges into them
instead of adding them again.

## Budgeted amounts

`update_budget_month_amounts` sets what is budgeted for one or more
categories, up to 100, in one month. It is all of them or none.
`move_budgeted_amount` moves an amount from one category to another in one
month, both sides or neither.

- **The call says what each category has budgeted now.** If one has another
  amount by then, nothing changes (`changed-since`), and the answer says which,
  by its place in the call, and what there is.
- **A move is never made twice** by repeating the call: the amounts show that
  it was made. Only if someone put both back exactly as they were would the
  same call move it again.
- **A move adds a line to the month's notes,** the one Actual's app adds:
  `- Reassigned 20.00 from Fun → Food on December 28`. The amount is always
  written `1,000.50`, whatever number format the budget has. Setting an amount
  doesn't add one.
- **You can go below zero,** as in Actual: moving more than a category has, or
  budgeting more than there is. The answer says so (`negative`, and To Budget).
- **Income** has a budgeted amount only in a tracking budget, where it can be
  set. Nothing is moved from it or to it.
- **Hidden categories** can be changed, and the answer says that they are
  hidden.
- **Any month that the budget has,** past ones too: every later month follows
  from it. One past the budget's last month is refused.
- **Not changed here:** money held for next month, and whether a category rolls
  its overspending over.

To undo one, ask for the amounts that the answer says were there before. The
line in the notes stays: remove it in Actual.

## Schedules

Five tools change your scheduled payments, or what is linked to them. None
deletes a schedule: do that in Actual.

`update_transaction_schedule` links a transaction that is there to the schedule
it paid, or unlinks it, and changes nothing else of either.

- **It doesn't move the schedule's next date.** The answer says whether the
  transaction pays that day (`paysNextDate`). If it doesn't and you did pay
  early, ask to skip that day too.
- **The payee, account and amount may be others** than the schedule's, as in
  Actual. The answer has both, so look at them.
- **Both sides of a transfer** are linked together, and **a split** as a whole.
  A starting balance, and anything in a closed account, is refused.

`create_schedule_payment` adds the payment of a schedule's next day when it
isn't in the account yet.

- **Only the next day can be paid.** If a link alone wouldn't tell Actual that
  it is paid, the next date is moved on with it, and a schedule with no later
  day is completed.
- **Say what you paid** if the schedule has only an approximate amount or a
  range.
- **It may be there already** (`possible-duplicate`): the account has a
  transaction with that amount within 7 days, linked to no schedule: link that
  one. Or it has a payment linked to this schedule in the week before the day,
  which may be that day's, paid early: skip the day instead. If neither is this
  payment, say that this is another. When the schedule falls on another day of
  that week too, an early payment is only noticed if that day has its own; and
  when Actual can't work out the schedule's days, it isn't noticed.
- **A schedule that divides its payment** among categories is paid with
  `create_transaction` and `splits`.
- **Paid after several missed days,** it counts for all of them, as in Actual.
- **Each payment has a request key of its own.** With the key of an earlier
  one, nothing is added, and the answer is that earlier payment
  (`created: false`), even if the call says another day: Actual doesn't keep
  which day a payment was for.
- **If you changed the schedule's rule by hand** so that its later days can't
  be told, a payment that has to move the date is refused, and so is a skip:
  do it in Actual. A schedule is completed only when it surely has no later
  day.

`update_schedule` changes the amount, the dates, or both. Payments already made
stay as they are.

- **The call says what both are now,** and is refused (`changed-since`) if
  either is another by then.
- **New dates work out the next one again from today,** so a day that you
  skipped, or paid early, is due again unless the new dates start after it. A
  new amount alone doesn't do that.
- **Refused:** a completed schedule; money out turned into money in; dates with
  no day from today on; and an amount or a date that you set by hand, in the
  schedule's rule, to something a schedule can't have. Conditions and actions
  that you added to the rule are kept.
- **Its name, payee, account and whether it posts by itself** are changed in
  Actual.

`update_schedule_next_date` skips the next day of a schedule that repeats:
nothing is paid. These tools can't undo it. A payment made once, or the last
day of one, can't be skipped.

`create_schedule` plans a payment, an income or a transfer between two of your
accounts. Nothing is added to an account by the call.

- **It posts by itself only if you ask for that.** Actual then adds each
  payment on its day, when it is opened. One due the very day that the
  schedule is created or changed here can come a day late: an Actual that is
  open runs its schedules once a day, and may have done so already.
- **A name that another schedule has** is refused, and so is one with the
  payee, account and amount of another that isn't completed
  (`possible-duplicate`), unless you say that it is another.

## A payment added twice

A schedule that posts by itself can still add a payment twice:

- **when it is paid before its day** and added with `create_transaction`, or
  only linked: Actual looks for a payment only from that day on.
  `create_schedule_payment` moves the date itself; else, skip that day;
- **when one of your rules
  [may make a payee](#what-your-rules-fill-in), splits the payment, or
  fails:** the schedule may not be found. The answer says so
  (`scheduleNotChecked`), and `update_transaction_schedule` links it.

## Why it is built this way

Decisions
[0019](decisions/0019-writes-are-off-and-one-at-a-time.md) (writes),
[0028](decisions/0028-update-and-delete-one-plain-transaction.md)
(updates and deletes),
[0029](decisions/0029-a-split-is-a-transaction-a-transfer-is-a-tool.md)
(splits and transfers),
[0030](decisions/0030-a-new-transaction-is-linked-to-its-schedule.md)
(schedules),
[0037](decisions/0037-rules-fill-in-what-is-left-empty.md)
(rules),
[0033](decisions/0033-several-are-marked-cleared-in-one-call.md)
(cleared),
[0039](decisions/0039-a-statement-is-compared-and-its-missing-lines-added.md)
(statements),
[0035](decisions/0035-an-account-is-reconciled-with-the-banks-balance.md)
(reconciling),
[0038](decisions/0038-budgeted-amounts-are-set-or-moved-by-what-they-are-now.md)
(budgeted amounts) and
[0040](decisions/0040-schedules-are-changed-paid-and-created-by-five-tools.md)
(changing and paying schedules).
