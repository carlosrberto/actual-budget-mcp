# What you can ask

Ask in your own words, and your AI app picks the right [tools](tools.md).

## About your budget

| you say | what happens |
| --- | --- |
| "How much do I have left for groceries this month?" | the category's balance, including what was left from earlier months |
| "Where did most of my money go last month?" | spending by category, the largest first |
| "How much do I usually spend on eating out?" | the category month by month, and its average |
| "Which bills are due in the next two weeks?" | the payments due, from your schedules in Actual |
| "Here's my bank statement. Is anything missing in Actual?" | [each line](tools.md#checking-a-bank-statement) matched, missing or doubtful. Attach the file to your message |
| "How much did we spend on food each month this year, without the holidays?" | a total for each month, and what was left out |
| "Who did I pay the most since October?" | spending by payee |
| "What do my rules do with Corner Market?" | the rules that name it, in words |
| "Do I have more than at the start of the year?" | assets, debts and net worth, month by month |
| "What would my automations budget in January?" | each category's automations, and how much they ask for |
| "Did I forget to categorize anything?" | the transactions with no category |
| "My bank says I have 657.30 in checking. Does Actual agree?" | the difference, if there is one |

## Changing your budget

[`writes` must be enabled](writes.md) for these. The app should tell you what
will change and wait for your yes.

| you say | what happens |
| --- | --- |
| "I spent 24.50 at Corner Market today, on my credit card." | a transaction is added; your rules may give its category |
| "I paid 80 at the supermarket from checking: 60 for groceries and 20 for the house." | one transaction, split between two categories |
| "Move 50 from eating out to groceries." | the money moves between the two in this month's budget |
| "I paid the rent today." | the rent's scheduled payment is added. It needs a schedule in Actual |
| "My gym now costs 45 a month. Update the scheduled payment." | the gym's schedule expects 45 from now on. It needs a schedule in Actual |
| "I moved 300 from checking to savings." | a transfer is added to both accounts in Actual; nothing moves at the bank |
| "The cinema on the 20th was fun, not groceries." | its category is changed |
| "Set 450 for groceries in January." | the budgeted amount is set |
| "Save 1,200 for the holidays by December." | a [budget automation](tools.md#budget-automations) is created; it budgets nothing until it is applied |
| "Fill groceries up to 600 every month, counting what's left over." | an automation is created that asks only for what is missing. What is over 600 stays, unless you ask to take it out |
| "Apply the automations for groceries and the holidays to January." | what they ask for is budgeted, in place of what each had |
| "Create a category for books, in Leisure." | an empty category is added to the group |
| "Move Pets to the Home group, after Garden." | the category moves, with everything it has |
| "Put a new group, Travel, before Leisure." | an empty category group is added there |
| "I don't use the Gym category any more. Hide it." | it leaves the budget page, and keeps its history |
| "Delete Takeaway and put it all in Eating Out." | its transactions and budgeted amounts, of every month, go to Eating Out. It can't be undone |
| "From now on, put everything from the bakery in Groceries." | a [rule](tools.md#changing-your-rules) is created. It acts on new transactions, not on those you have |
| "Bakery, BAKERY 01 and BAKERY 02 are the same shop. Keep Bakery." | the three payees [become one](tools.md#merging-payees). It can't be undone |
| "Skip the gym's next payment." | the schedule's next day is skipped |
| "From January I'll pay 12 a month for music, on the 3rd." | a schedule is created |

## With several budgets

Name the [budget](tools.md#several-budgets) in your question: "in Household,
how much is left for groceries?"

## Next steps

- [Tools](tools.md): the full list, and how each one behaves
- [Allow the MCP to change your budget](writes.md)
