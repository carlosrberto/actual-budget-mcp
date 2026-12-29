# What you can ask

Ask in your own words, and your AI app picks the right tool. A *tool* is one
action the server offers, such as listing your accounts.

- [Example questions](#example-questions)
- [Read-only tools](#read-only-tools) and [write tools](#write-tools)
- [Several budgets](#several-budgets)
- [Reading the answers](#reading-the-answers), [bank
  statements](#checking-a-bank-statement), [filters](#filters) and
  [dates](#dates-and-time-zones)
- [How changes work](#how-changes-work), with the rules for
  [transactions](#refused-transactions), [transfers and
  reconciling](#transfers-changes-and-reconciling),
  [statements](#adding-missing-statement-lines), [budgeted
  amounts](#budgeted-amounts) and [schedules](#schedules)

## Example questions

Some questions to start with:

| you say | what happens |
| --- | --- |
| "How much do I have left for groceries this month?" | the category's balance, with what came from earlier months |
| "Where did most of my money go last month?" | spending by category, the largest first |
| "How much do I usually spend on eating out?" | the category month by month, and its average |
| "Which bills are due in the next two weeks?" | the payments due, from your schedules in Actual |
| "Here's my bank statement. Is anything missing in Actual?" | [each line](#checking-a-bank-statement) matched, missing or doubtful. Attach the file to your message |
| "How much did we spend on food each month this year, without the holidays?" | a total for each month, and what was left out |
| "Who did I pay the most since October?" | spending by payee |
| "Do I have more than at the start of the year?" | assets, debts and net worth, month by month |
| "Did I forget to categorize anything?" | the transactions with no category |
| "My bank says I have 657.30 in checking. Does Actual agree?" | the difference, if there is one |

With [changes turned on](writes.md), the app should tell you what will change
and wait for your yes:

| you say | what happens |
| --- | --- |
| "I spent 24.50 at Corner Market today, on my credit card." | a transaction is added; your rules may give its category |
| "I paid 80 at the supermarket from checking: 60 for groceries and 20 for the house." | one transaction, divided in two |
| "Move 50 from eating out to groceries." | budgeted money is moved, this month |
| "I paid the rent today." | the rent's scheduled payment is added. It needs a schedule in Actual |
| "My gym now costs 45 a month. Update the scheduled payment." | the gym's schedule expects 45 from now on. It needs a schedule in Actual |
| "I moved 300 from checking to savings." | a transfer is added, both sides; nothing moves at the bank |
| "The cinema on the 20th was fun, not groceries." | its category is changed |
| "Set 450 for groceries in January." | the budgeted amount is set |
| "Skip the gym's next payment." | the schedule's next day is skipped |
| "From January I'll pay 12 a month for music, on the 3rd." | a schedule is created |

With [several budgets](#several-budgets), name the budget: "in Household, how
much is left for groceries?"

## Read-only tools

Read-only tools never change your budget. Amounts are in the budget's
currency, and money out is negative, as in Actual. Each answer lists what it
left out, and why.

| tool | returns |
| --- | --- |
| `list_accounts` | Your accounts, their balances and the totals Actual shows. |
| `get_budget_month` | A month as Actual's budget page shows it: what is left to budget, and each category's budgeted amount, activity and balance. |
| `get_spending_summary` | Spending in a period, by category, category group, payee or account, and by month. [Filters](#filters) narrow it down. |
| `search_transactions` | Transactions by date, account, category, category group, payee, text, size or direction, or only the uncategorized ones. |
| `list_schedules` | Scheduled payments: dates, amounts, what is due or missed, and the total for the coming days. |
| `get_category_trend` | One category month by month, with its monthly average, or up to fifteen side by side with their total. |
| `get_net_worth` | Assets, debts and net worth at the end of each month, and each account's balance if asked. |
| `list_categories` | Category groups and their categories. |
| `list_budget_months` | The budget's months, with their totals. |
| `list_payees` | Payees, all or filtered by name. |
| `get_account_reconciliation` | An account's cleared and uncleared balances, how many transactions reconciling would lock, and the date it was last reconciled. Give it the bank's balance to see the difference. |
| `get_statement_comparison` | Up to 100 lines of a bank statement against one account: each line matched, missing or [doubtful](#checking-a-bank-statement), and the transactions missing from the statement. |

## Write tools

[`writes` must be enabled](writes.md) to allow the MCP server to make changes
to your budget:

| tool | does |
| --- | --- |
| `create_transaction` | Adds one transaction to an account, with an existing or new payee. A payment can be split among categories. If you leave out the category or notes, [your rules in Actual](#your-rules-in-actual) may fill them in. |
| `create_statement_transactions` | Adds up to 100 missing statement lines to an account, marked cleared: all of them or none. |
| `create_transfer` | Adds a transfer between two of your accounts: both sides, linked. Nothing moves at the bank. |
| `update_transaction_category` | Sets, replaces or clears the category of one transaction, or of one part of a split. |
| `update_transactions_cleared` | Marks up to 100 transactions cleared, or uncleared, in one call: all of them or none. |
| `reconcile_account` | Locks an account's cleared transactions and records the reconciliation date, if they add up to the bank's balance. |
| `update_transaction` | Changes the account, day, amount, payee or notes of one transaction. |
| `delete_transaction` | Deletes one transaction. It can't be brought back. |
| `update_budget_month_amounts` | Sets the budgeted amounts of up to 100 categories in one month: all of them or none. |
| `move_budgeted_amount` | Moves budgeted money from one category to another within a month, and records the move in the month's notes, as Actual does. |
| `update_transaction_schedule` | Links an existing transaction to the [schedule](#schedules) it paid, or unlinks it. |
| `create_schedule_payment` | Pays a schedule's next day by adding a linked transaction (both sides, for a transfer). |
| `update_schedule` | Changes a schedule's amount, dates, or both. |
| `update_schedule_next_date` | Skips the next day of a repeating schedule. |
| `create_schedule` | Creates a scheduled payment, income or transfer. |

## Several budgets

With [more than one budget](principals.md#several-budgets-for-one-user), you
get the same tools plus one more:

| tool | returns |
| --- | --- |
| `list_budgets` | Your budgets by name, and whether each can be changed. |

Every other tool then takes a `budget` name, and repeats it in the answer.
Name the budget in your question. There is no default: a call without a name
is refused with the list of your budgets, and your app should ask you which
one.

- **Each call covers one budget.** To compare two, the app makes two calls.
- **Write tools** appear if you can change at least one of your budgets. On a
  read-only budget they are refused (`writes-off`).
- **Your questions run one at a time,** even across budgets.

With one budget there is no `list_budgets`, and no tool takes a `budget`.

## Reading the answers

**Splits** are listed part by part. Each part also carries the total
(`split.amount`), the amount on your bank statement.

**Scheduled payments** name their schedule (`schedule`), and so do the parts
of a split. Without that field, the transaction isn't linked to a schedule.

**The bank's balance** comes from you, and the app is told never to use
Actual's instead. Give today's balance, not one from an old statement: every
cleared transaction counts, whatever its date, as in Actual. Money owed is
negative, so a credit card with 87.50 to pay is -87.50. A split counts as one
transaction to lock.

**Budgeted and left are different amounts.** A category with 0 budgeted can
still have money left from last month. The two tools for budgeted amounts work
with the *budgeted* figure. Their answers show both figures, before and after
the change, and To Budget in an envelope budget.

**Transfers** between your accounts don't count as spending, except a
categorized transfer to an off-budget account. Uncategorized income isn't
subtracted from spending: the answer shows it separately.

## Checking a bank statement

Attach the statement or paste it, and ask the app to check one account. The
app sends the server only the day and amount of each line. The bank's text
stays in the app.

- **Matched:** a transaction has exactly the same amount, within 7 days of the
  line, as in Actual's own import. Splits match by their total, and transfers
  by this account's side.
- **Doubtful:** several lines and transactions could pair up in more than one
  way, such as three equal bus fares. The server never guesses: the app shows
  you the group, and you decide. The answer also counts the missing lines and
  the unmatched transactions in the group, which are the same however you pair
  them.
- **Money out is negative,** even if your card's statement prints purchases
  without a sign. If more lines would match with the signs reversed, the
  answer says so (`signsLookReversed`).
- **The account's starting balance** is left out of the comparison, and the
  answer says so.
- **Long statements** are compared in parts, each with its own dates.
  Transactions outside a part's dates are marked, as the next part may match
  them.
- **Recent uncleared transactions** without a line may not have reached the
  bank yet.

With changes turned on, the app can then [add the missing
lines](#adding-missing-statement-lines) you approve, mark the matched
transactions cleared, and reconcile the account.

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

- `account`, `category`, `categoryGroup` and `payee` each take an id, an exact
  name, or a list. A transaction must match every filter, and any one value
  within a list.
- `category` and `categoryGroup` combine: you get the named categories plus
  every category in the groups.
- `exclude` takes the same four fields and wins over the other filters.
  Transactions without a category or payee are never excluded by one.
- Unknown and ambiguous names are errors, never ignored. So is including and
  excluding the same thing, or excluding every category of a group.

The answer lists the applied filters in `filters`. With a filtered spending
total, `leftOut` starts with the spending outside the filters, so the two add
up to the period's full spending. The rest of `leftOut`, such as income and
transfers, is counted within the filters.

Long answers by month may not fit in an app. Spending lines are then cut, and
`leftOut` says so. Too many accounts or categories side by side are refused:
ask for fewer months.

## Dates and time zones

**"Today" and "this month" follow the server's time zone.** On your computer,
that is your own. In a container it is UTC unless you [set
`TZ`](container.md#settings). With the wrong time zone, the server is a day
ahead or behind for a few hours each day: a payment due today can show as
missed or upcoming, and around midnight at the end of a month you can get the
wrong month. All users of a server share one time zone.

## How changes work

- **Each call makes one change,** and answers once Actual has saved it. If the
  server can't confirm the save, it answers `write-unconfirmed`. Repeating the
  same request is safe: it never adds a duplicate.
- **Expected payments are linked to their schedule,** as in Actual, so that an
  automatic schedule doesn't add them again. The answer names the schedule.
- **Your rules in Actual can fill in a missing category or notes,** [and
  nothing else](#your-rules-in-actual). No new rules are created.

## Refused transactions

`create_transaction` refuses:

- **Dates over ten years ago or a year ahead,** usually a mistyped year.
  Actual would add every month in between to your budget. A wrong year within
  those limits goes unnoticed.
- **Likely duplicates:** the account already has a transaction with the same
  day, amount and payee. Splits are compared by their total. If it really is a
  second payment, say so and the app can add it.
- **A request key reused for a different transaction.** Your app gives each
  new transaction a key, so a repeated call finds the original instead of
  adding a copy. The same key with different details is refused, even if the
  difference is your own edit in Actual. A missing category or notes doesn't
  count as a difference, as your rules may have filled them in.
- **A request key already used in another of your budgets**
  (`request-key-used`), as repeating a call with the wrong budget would add
  the payment twice. The server remembers each user's last 10,000 keys until
  it restarts. After that, a repeat in the same budget still finds the
  original, but a repeat in another budget is added.
- **Splits with the wrong total:** the parts must add up exactly to the
  amount.

## Your rules in Actual

When `create_transaction` gets no category or no notes, your rules in Actual
may fill them in, as they do when you type a transaction in Actual.

- **Your request always wins.** Rules never change the account, day, amount,
  payee or cleared state, nor a category or notes you gave.
- **The answer reports it:** the fields your rules filled in
  (`filledByRules`), and the other fields they would have changed
  (`leftOutOfRules`). It never includes the rules themselves.
- **Rules run in sequence, as in Actual, and only the final result counts.**
  Suppose one rule renames the payee, and a later rule picks a category for
  the new name. The transaction gets the category but keeps the payee you
  asked for, and `leftOutOfRules` lists the payee.
- **Some rules are skipped entirely:** those that split the transaction,
  delete it or make it a transfer, those that fail, and those that may create
  a payee. The transaction is added as you asked, and the answer says why
  (`rulesNotUsed`).
- **`may-make-payee` affects every transaction.** One of your rules sets the
  payee by typed name, template or formula, and could create a new payee.
  While it exists, no transaction gets its category, notes or schedule link
  from your rules. To fix it, edit the rule in Actual and pick an existing
  payee. If the rule uses a fixed name, you can create a payee with exactly
  that name instead.
- **Categories are left out where they don't apply,** as in an off-budget
  account. For a split, rules can only fill in the notes.
- **To skip your rules,** say so: the app sends `applyRules: false`. The
  payment is still linked to its schedule.
- **Transfers, updates and deletes** don't use your rules.

## Transfers, changes and reconciling

`create_transfer` refuses the same mistakes as `create_transaction`. It checks
both accounts for duplicates by day and amount, as one side may have come from
a bank import. To link two existing transactions, use Actual.

`update_transaction` and `delete_transaction` change one transaction. The call
includes its current values, and is refused if they are out of date
(`changed-since`). They also refuse:

- **transfers and splits,** except the payee and notes of a split's part;
- **reconciled transactions and starting balances,** except their notes (use
  `update_transaction_category` for the category);
- **anything in a closed account.**

Make those changes in Actual. Editing a payment's day, amount or account
doesn't change its schedule link.

`update_transactions_cleared` marks up to 100 transactions cleared or
uncleared in one call, as when you check a bank statement. If any can't be
marked, nothing changes, and the answer lists the problems. The call includes
each transaction's day and amount, and is refused if any is out of date
(`changed-since`).

- **Already marked transactions** stay as they are, and the answer says so.
- **Splits** are marked as a whole, as in Actual. The call uses the split's
  total, shown on each part in a search. A single part is refused.
- **Transfers** have a separate cleared state on each side.
- **Reconciled transactions** can't be marked uncleared until you unlock them
  in Actual. Deleted transactions and closed accounts are refused too.

To undo it, ask for the opposite on the same transactions.

`reconcile_account` works like "Lock transactions" in Actual: it locks all of
an account's cleared transactions and records the date. The call includes the
bank's current balance, and the number of transactions to lock from
`get_account_reconciliation`.

- **Give the balance yourself,** from your bank. The app is told to ask you
  for it. Actual's own balance would always match, and prove nothing.
- **If the balances differ, nothing is saved,** and the answer shows the
  difference (`balances-differ`). It is also refused if the number of
  transactions to lock has changed (`changed-since`).
- **It never adds an adjustment by itself.** First look for a payment that is
  missing, wrong or not cleared. If you do want an adjustment, have the app
  add it as a cleared transaction, then reconcile.
- **Money owed is a negative balance,** as on a credit card.
- **Splits** count as one and are locked with all their parts. **Transfers**
  are locked only in this account.
- **With nothing to lock,** only the date is updated, each time you ask.
- **If the account changes in Actual at the same moment,** the answer says
  whether it still matches the bank (`matchesBank`).
- **Closed accounts** are refused. Off-budget accounts are fine.
- **Repeating it after a lost answer is safe.** If everything is already
  locked and the balance still matches, nothing changes: the answer has
  `changed: false` and the last reconciliation date.

To undo it, unlock the transactions in Actual, one at a time.

## Adding missing statement lines

After `get_statement_comparison`, `create_statement_transactions` adds the
missing lines you approve to the account: up to 100 in one call, all of them
or none, marked cleared. Each line can have a payee, category and notes, as in
`create_transaction`. New payees are created once, your rules fill in missing
categories and notes, and payments are linked to their schedules.

- **Likely duplicates are refused** (`possible-duplicate`): the account
  already has a transaction with the same amount within 7 days, or two lines
  in the list have the same day and amount. This check is wider than in
  `create_transaction`, because bank dates can be a few days off. It also
  catches a statement you already added in another conversation. Tell the app
  which lines are really new, and it sends those again with `allowDuplicate`.
- **Every line is checked first.** If any fails, nothing is added, not even a
  new payee. The answer groups the problems by reason and gives their
  positions, such as `transactions[2]`: the first ten for each reason, and a
  count of the rest.
- **One request key covers the whole call.** Repeating it after a lost answer
  finds the transactions and adds nothing. It is refused if the list is
  different, or if any of those transactions was changed or deleted since.
- **Splits and transfers aren't included.** Use `create_transaction` and
  `create_transfer` with `cleared: true`.
- **The statement's order is kept** for transactions on the same day.

If you later import a bank file into Actual, it merges with these transactions
instead of adding them again.

## Budgeted amounts

`update_budget_month_amounts` sets the budgeted amount of up to 100 categories
in one month: all of them or none. `move_budgeted_amount` moves money from one
category to another within a month.

- **The call includes the current budgeted amounts.** If any is out of date,
  nothing changes (`changed-since`), and the answer shows the position in the
  call and the actual amount.
- **Repeating a move is safe,** because the current amounts show it was
  already made. It would only run again if someone had put both amounts back
  exactly.
- **A move adds a line to the month's notes,** as Actual does: `- Reassigned
  20.00 from Fun → Food on December 28`. Amounts there always look like
  `1,000.50`, whatever your number format. Setting an amount adds no line.
- **You can go below zero,** as in Actual: moving more than a category has, or
  budgeting more than there is. The answer says so (`negative`, and To Budget).
- **Income categories** can only be budgeted in a tracking budget. Money can't
  be moved from or to them.
- **Hidden categories** can be changed, and the answer marks them as hidden.
- **Past months** can be changed too, and later months follow from them.
  Months after the budget's last one are refused.
- **Not supported:** holding money for next month, and rolling over
  overspending.

To undo a change, ask for the previous amounts, shown in the answer. The line
in the notes stays until you remove it in Actual.

## Schedules

Five tools change your scheduled payments or their links. To delete a
schedule, use Actual.

`update_transaction_schedule` links an existing transaction to the schedule it
paid, or unlinks it. Nothing else changes.

- **The schedule's next date doesn't move.** The answer says whether the
  transaction covers that date (`paysNextDate`). If it doesn't, because you
  paid early, ask to skip that date too.
- **The payee, account and amount can differ** from the schedule's, as in
  Actual. The answer shows both, so compare them.
- **Transfers** are linked on both sides, and **splits** as a whole. Starting
  balances and closed accounts are refused.

`create_schedule_payment` adds the payment for a schedule's next day, if it
isn't in the account yet.

- **Only the next day can be paid.** If needed, the schedule's next date moves
  forward too, so that Actual sees it as paid. A schedule with no later dates
  is completed.
- **Give the amount you paid** if the schedule has an approximate amount or a
  range.
- **Likely duplicates are refused** (`possible-duplicate`) in two cases. If
  the account has an unlinked transaction with the same amount within 7 days,
  link it instead. If a payment linked to this schedule was made in the week
  before, you may have paid early: skip the day instead. If it really is a new
  payment, say so. An early payment can go unnoticed when the schedule repeats
  within the same week, or when Actual can't calculate its dates.
- **Schedules split among categories** need `create_transaction` with `splits`
  instead.
- **After several missed days,** one payment covers all of them, as in Actual.
- **Each payment has its own request key.** Reusing the key of an earlier
  payment adds nothing and returns that payment (`created: false`), even if
  the call has a different day. Actual doesn't record which day a payment was
  for.
- **If you edited the schedule's rule by hand,** its later dates may be
  impossible to calculate. Skips, and payments that need to move the date, are
  then refused: use Actual for them.

`update_schedule` changes the amount, the dates, or both. Payments already made
stay as they are.

- **The call includes the current amount and dates,** and is refused if either
  is out of date (`changed-since`).
- **With new dates, the next one is recalculated from today.** A day you
  skipped or paid early becomes due again, unless the new dates start after
  it. A new amount alone doesn't affect the dates.
- **Refused:** completed schedules, turning money out into money in, dates
  entirely in the past, and rules you edited by hand to an amount or date
  schedules don't support. Your own conditions and actions in the rule are
  kept.
- **Change the name, payee, account and automatic posting** in Actual.

`update_schedule_next_date` skips the next day of a repeating schedule,
without paying it. These tools can't undo a skip. One-time schedules, and the
last day of a schedule, can't be skipped.

`create_schedule` plans a payment, an income or a transfer between your
accounts. It adds no transaction.

- **Automatic posting is off unless you ask for it.** With it on, Actual adds
  each payment on its day, when you open Actual. A payment due on the day you
  create or change the schedule can appear a day late, as Actual runs
  schedules once a day.
- **Duplicate names are refused.** A schedule with the same payee, account and
  amount as an active one is refused too (`possible-duplicate`), unless you
  confirm it is a new one.

## Duplicate scheduled payments

An automatic schedule can still add a payment twice:

- **If you pay early** and add the payment with `create_transaction`, or only
  link it. Actual looks for payments from the due date on. Use
  `create_schedule_payment`, which moves the date, or skip that day.
- **If one of your rules [may create a payee](#your-rules-in-actual), splits
  the payment, or fails.** The schedule may not be found, and the answer says
  so (`scheduleNotChecked`). Link the payment with
  `update_transaction_schedule`.

## Design decisions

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
