# 0039. A bank statement is compared by this server's rule, and its missing lines are added in one call

Date: 2026-12-28
Status: accepted; the comparison and adding several, a line matched on
exactly its amount at most 7 days apart, several candidates doubtful and
never a guess, and what is added marked cleared, were decided by the user on
2026-12-28 (#36). The choices under "To confirm" were confirmed by the user on
the same day: 1 to 11 are the design's, on the issue; the rest were taken
while building.
Adds tools to [0019](0019-writes-are-off-and-one-at-a-time.md), a kind of
name to [0018](0018-a-tool-is-named-verb-first.md), and comes before
[0033](0033-several-are-marked-cleared-in-one-call.md) and
[0035](0035-an-account-is-reconciled-with-the-banks-balance.md) in checking a
statement

## Context

A person checking a statement looks for each line in the account, adds what
is missing, marks what matched cleared and reconciles. The client can read
the statement; matching a hundred lines by searching for each, and adding
the missing ones one call at a time, is a hundred calls to allow and as many
guesses.

Actual has an import that matches. Read in Actual 26.12.0 (loot-core's
`src/server/accounts/sync.ts`, bundled in `@actual-app/api`'s
`dist/index.js`; the repository `actualbudget/actual` at the tag `v26.12.0`):

| `importTransactions` | |
| --- | --- |
| a line's candidates | the same amount, from 7 days before to 7 after (`matchTransactions`) |
| several candidates | the same payee first, else the nearest day (`compareFuzzyMatchCandidates`): it chooses |
| a split | its parts are candidates too (`v_transactions` has them): a line of 30 merges into the 30 part of a 50 split |
| a match | is written on: imported id and payee, `cleared`, and an empty payee, category or notes |
| a reconciled match | is ignored, and never added again |
| the person's rules | run in full: they may change the amount, split or delete |
| the order of what it adds | `sort_order` is `now − place × 1024` (`reconcileTransactions`); rows of one message otherwise share the time, and come back in any order on one day |
| repeating it | makes new ids, so a repeat can't be recognized |

## Decision

**Two tools.** `get_statement_comparison` compares 1 to 100 lines with one
account and changes nothing. `create_statement_transactions` adds 1 to 100
transactions to one account, each cleared, all or none. Actual's import isn't
used: it chooses among candidates, matches parts of splits, and writes.

**A line is its day and signed amount, and nothing else.** The client keeps
the bank's description and finds a line by its place in the list, from 0.
Text from outside then never reaches this server. Both tools take the same
signed amount (`"-12.50"`), so a missing line is copied, not converted.

**A line's candidates** are the account's transactions with exactly its
amount, at most 7 days before or after it, both ends included: the import's
window. A split is its whole, as the bank shows it; a transfer is this
account's side; a reconciled one is a candidate, or its line would look
missing and be added again. The starting balance is no line's: it is left
out, and `leftOut` says so.

**Lines and transactions linked through shared candidates form a group:**

| the group has | answer |
| --- | --- |
| one line, no transaction | `missing` |
| one line, one transaction | `matched` |
| no line, one transaction in the period | `onlyInActual` |
| anything else | `doubtful`, the whole group in one entry |

`missingAtLeast` says how many of a group's lines are missing whichever
pairing is true, and `onlyInActualAtLeast` how many of its candidates are no
line's: the group's size less the most pairs it can make at once (a maximum
matching, `mostPairs`). A candidate counted there isn't in `onlyInActual`. Three equal fares and their three transactions are one
doubtful entry, even when the days pair them up: the maintainer's rule, taken
literally, and the one function `pairsOf` in `src/tools/statement-match.ts`.

**`signsLookReversed`** is there when more lines would have a candidate of
the opposite sign: a card's statement read with the wrong sign is otherwise
"all missing", and added upside down.

**A statement of more than 100 lines is compared in parts,** by period. A
transaction matched in one part may be dated in the next, whose line would
match it too. Each such row has `outsidePeriod`, and the answer counts them
(`matchedOutsidePeriod`); its description says that one found in two parts
is doubtful.

**Adding** takes per item the day, the amount, and `create_transaction`'s
payee, new payee, category and notes, all optional; `applyRules` and one
request key are for the whole call. No split and no transfer: each has its
tool, which takes `cleared: true`.

- **Every item is checked before anything is written,** by the tool and by
  the adapter, and a refusal names those at fault by their place,
  `transactions[2]` (`lines[2]` in the comparison), grouped by why: ten
  places for each reason and how many more, as 0038 does, and what doesn't
  fit in 1500 characters (`maxReason`) counted (`src/actual/places.ts`). A
  longer reason would reach the client as none.
- **A new payee is made once,** however many items name it, before any rule
  runs. The rules then run over one item after another, each linked to the
  schedule it pays apart (`ChangeWriter.addEach`): two lines can pay two
  schedules, or one. Together they would see each other's payees as made by
  a rule (`src/actual/rules-run.ts`), and be refused for it.
- **All go in one `transactions-batch-update`,** one sync: on the server all
  or none. Each gets the import's `sort_order`, so a day lists them in the
  statement's order.
- **Each id is made from the request key and the item's place,** not the
  list's length: a list one shorter, repeated, finds its first items. A
  repeat that finds all of them, as asked, answers `created: false` and sends
  nothing; some of them, one changed or one deleted since, is refused.
- **Probably there already** (`possible-duplicate`): the account has a
  transaction that the comparison would match the item with, reconciled ones
  and transfers too, or an earlier item has its day and amount. Wider than
  `create_transaction`'s same day and payee, as a line is a week loose and its
  payee the client's reading; it also stops the same statement given again
  with a new key. `allowDuplicate` is per item.

**A bank file imported later** still finds these: they have no
`imported_id`, so the import merges into them (0019).

**The log** has one `write` line with the id of each transaction and of each
payee made, as `create_transaction`'s has one; the comparison has the `tool`
line every read has.

## To confirm

| # | choice | why | to change it |
| --- | --- | --- | --- |
| 1 | **The comparison is ours,** with Actual's window. | the import guesses, matches parts and writes | – |
| 2 | **`get_statement_comparison`.** | `get` is one computed view; no new verb | the module's name |
| 3 | **`create_statement_transactions`,** and `create_<things>` in the rule. | plural says several; "statement" says why they come cleared, where a plain `create_transactions` would have another default than `create_transaction` | the name; `docs/tool-names.md`, `src/tools/tool-names.test.ts` |
| 4 | **Always cleared,** with no argument. | the maintainer's decision | an optional field |
| 5 | **Equal payments are doubtful even when the days pair up.** | the maintainer's rule, literally | `pairsOf` in `src/tools/statement-match.ts` |
| 6 | **No bank description,** in either tool. | nothing matches by it; less text from outside | an optional field |
| 7 | **Signed amounts in both,** where `create_transaction` has a `direction`. | a line is copied as it is | `statementAmountInput` in `src/tools/transaction-input.ts` |
| 8 | **One request key per call.** | all or none is one request | – |
| 9 | **The wider duplicate check.** | above | `likelyThere` in `src/tools/statement-match.ts` |
| 10 | **No splits and no transfers** in the list. | each has its tool | `checkAddList` in `src/actual/change-kinds/create-transactions.ts` |
| 11 | **100 lines, 100 items, a year.** | the size of the answer, and what `update_transactions_cleared` takes | `MAX_ADDED`, which the comparison's `MAX_LINES` follows, and `MAX_DAYS` |
| 12 | **`matchedOutsidePeriod`,** a count in the answer, besides `outsidePeriod` on each row. | a client comparing in parts is told to look, in the one answer that can see it | `describeComparison` in `src/tools/get-statement-comparison.ts` |
| 13 | **The starting balance is never a duplicate,** as it is never a match. | a line the comparison calls missing can be added | `likelyThere` |
| 14 | **Two new payees whose names differ only in case are one,** with the first one's spelling. | `create_transaction` refuses a new payee whose name an existing one has in another case | `newNames` in `src/actual/change-kinds/create-transactions.ts` |
| 15 | **A list of which one was deleted since says so,** by its place, before saying that only some are there. | it is the likelier mistake to put right | `make` there |
| 16 | **The log line has the first `scheduleNotChecked` and `rulesNotUsed`** of the items, as it has room for one. | the answer has each item's | `touched` there |
| 17 | **The comparison's description doesn't name the tool that adds:** someone without writes hasn't it. The guide's line, given only to who has both, says the way through. | a description names only tools whoever has it has (`guide.test.ts`) | `src/tools/guide.ts` |
| 18 | **`onlyInActualAtLeast`,** a count on a doubtful group, with `missingAtLeast` from the most pairs the group can make. | a candidate no line can have is otherwise counted nowhere | `mostPairs` in `src/tools/statement-match.ts` |

## Alternatives

- **`importTransactions` with `dryRun`.** It gives a match it would leave
  alone as `ignored`, without which transaction it is, or that there were
  two; and it chooses.
- **Searching each line.** A hundred calls, and the client guesses among
  candidates.
- **`create_transaction` a hundred times.** A hundred calls to allow, and a
  statement half added when one fails.
- **Pairing equal amounts of the same day by themselves.** Fewer doubtful
  entries for fares and coffees; it is the maintainer's to choose (row 5).

## Consequences

- A whole read as one row says it is a split (`isSplit` on `Transaction`).
- `ChangeWriter.add` is the case of one group of `addEach`, without an order
  of its own.
- Many small equal payments make long doubtful entries: what "never a guess"
  costs.
- A line the client skips isn't seen here. The last check is
  `get_account_reconciliation` with the bank's balance.
- A transfer missing on this side may be in the other account as a plain
  payment; `create_transfer` looks for that, this tool can't tell that a line
  is one.
