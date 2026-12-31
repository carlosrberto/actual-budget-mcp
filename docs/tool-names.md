# How a tool is named

For whoever adds a tool. The rule is
[decision 0018](decisions/0018-a-tool-is-named-verb-first.md), and
`src/tools/tool-names.test.ts` holds every registered tool to it.

A name is snake_case, verb first: `<verb>_<noun>`. The noun is plural for
a collection and singular for one thing.
Several things are updated together only by one field
([decision 0033](decisions/0033-several-are-marked-cleared-in-one-call.md)):
there is no `update_<things>`.

| name | what it does | hints |
| --- | --- | --- |
| `list_<things>` | a whole collection, with light filters at most | reads only |
| `search_<things>` | a filtered, paged query over a large set | reads only |
| `get_<thing>` | one item, or one computed view or report | reads only |
| `create_<thing>` | adds one | writes, not destructive |
| `create_<things>` | adds several, all or none ([decision 0039](decisions/0039-a-statement-is-compared-and-its-missing-lines-added.md)) | writes, not destructive |
| `update_<thing>` | changes several fields of one | writes, destructive |
| `update_<thing>_<field>` | changes that field only | writes, destructive |
| `update_<things>_<field>` | sets that field to one value on several, all or none | writes, destructive |
| `delete_<thing>` | removes one | writes, destructive |
| `reconcile_<thing>` | locks what one account has cleared, and dates it, if it matches the bank ([decision 0035](decisions/0035-an-account-is-reconciled-with-the-banks-balance.md)) | writes, destructive |
| `move_<thing>` | takes an amount from one and gives it to another, both or neither ([decision 0038](decisions/0038-budgeted-amounts-are-set-or-moved-by-what-they-are-now.md)) | writes, destructive |
| `apply_<things>` | budgets what the automations of the named categories ask for, all or none ([decision 0046](decisions/0046-automations-are-worked-out-by-actual-in-a-copy.md)) | writes, destructive |
| `merge_<things>` | gives all that some have to another, and deletes them ([decision 0053](decisions/0053-payees-are-merged-by-how-many-transactions-move.md)) | writes, destructive |

- **No other verb** without a new decision.
- **The hints follow from the verb.** "Reads only" is
  `readOnlyHint: true`; "destructive" is `destructiveHint: true`, as what
  was there before is replaced or gone. `idempotentHint` is set per tool:
  whether repeating the same call changes anything more.
- **A name says all that the tool can touch.** One that changes a
  transaction's category and nothing else is `update_transaction_category`,
  not `update_transaction`.
- **The module has the tool's name,** with `-` for `_`:
  `list_schedules` is `src/tools/list-schedules.ts`.
