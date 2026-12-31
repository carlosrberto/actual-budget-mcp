# tools

The MCP tools: those that read, and, for a person whose writes are on,
those that change the budget. A tool is a module with a `ToolSpec`
(`types.ts`): its name, description, Zod input and output schemas, its
hints, and `run`, which reads the budget through `BudgetAccess` and
returns plain data. It knows nothing about MCP, auth or people.

- A new tool is a new module built with `defineTool`, added to `TOOLS`
  in `index.ts`: nothing else changes. Its name follows
  [the rule](../../docs/tool-names.md), which a test holds it to.
- **A description** says what the tool does, when to use it, and which other
  tool is the right one when it isn't. One that changes the budget has `ON_YES`
  (`define-change.ts`) in it: a client may not read the server's instructions.
- A tool that changes the budget is built with `defineChange`
  (`define-change.ts`) and added to `CHANGE_TOOLS`; what it asks of the
  budget is a change of the adapter's
  ([adding one](../actual/README.md#adding-a-change)). It alone gets an
  `EditAccess`; `toolsFor` leaves it out for a person without writes. Each
  change it makes is a `write` line in the log. It reads what it needs
  before the change, and nothing after: a read that failed then would
  look like a change that did.
- What several changes take is in one place: a transaction's arguments in
  `transaction-input.ts`, the key that makes a repeat find the first in
  `request-key.ts`, and what a transaction is now, said before it is
  changed, in `current-transaction.ts`.
- What the two reconciling tools share, the bank's balance as they take it
  and where an account stands, is in `account-standing.ts`.
- What the two tools of budgeted amounts share, how an amount is said and what
  they answer, is in `budgeted-amounts.ts`.
- What the tools of budget automations share, how a call says one and how an
  answer shows a category's, is in `automation-line.ts`.
- What the tools of categories and of their groups share, how a call says a
  place and what one is now, and how an answer says where it stands, is in
  `category-place.ts`.
- What the tools of rules share, how a call says a rule's conditions and actions,
  and how an answer shows a rule, is in `rule-line.ts`.
- **Several budgets come by themselves.** A tool is written for one budget, the
  one its context reaches. For someone with several, `several-budgets.ts` adds
  a `budget` argument to every tool of the registry, runs the call with that
  budget's own tools, and puts its name in the answer
  ([decision 0036](../../docs/decisions/0036-several-budgets-through-one-connection.md)).
  A new tool gets all of it by being in `TOOLS` or `CHANGE_TOOLS`. It must:
  - have an object for its input and its output, with no field called
    `budget`;
  - if it changes the budget, say in `repeat` why the same call again is safe,
    in another budget too (`SafeRepeat` in `types.ts`; it doesn't compile
    without). `request-key`, for one that adds something: one key for the
    call, however many things it adds, from which all their ids are made;
    `used-keys.ts` refuses that key in another budget. `expected-state`, for
    one that replaces or removes, or adds to a list that is saved whole: the
    required arguments that say what it expects to find. `own-name`, for one
    that adds something known by its name, or by what it says, as a rule: the
    required arguments that are that;
  - have a line in `src/testing/change-args.ts`, with which the tests hold it
    to that.

  A refusal means that nothing was saved, and frees the key. `defineChange`
  sees to it: whatever fails once a change was made, or the first of several,
  is `write-unconfirmed`.

  `list_budgets` is the one tool made there, and not in the registry.
- `guide.ts` tells the client which tool is for what, in the server's
  instructions. A new tool needs a mention there: a test fails without it.
- A new tool also needs its row in the project's README and in
  [docs/tools.md](../../docs/tools.md): `docs.test.ts` fails without them.
- Input is `z.strictObject`: an unknown argument is an error, never
  ignored.
- What a tool throws becomes a `ToolFailure` (`define-tool.ts`): an
  adapter error keeps its code and fixed message, anything else is one
  generic failure.
- Amounts are integer cents until the answer, which gives each as
  `{ cents, formatted }` (`money.ts`), written as Actual's app writes
  it in the budget's currency.
- Build the answer in a plain function over what the adapter read
  (`describeAccounts`), tested without Actual.
- What a tool doesn't list or count goes in `leftOut` (`left-out.ts`),
  with the reason. A cut list keeps totals over every match
  (`paging.ts`).
- What counts as spending is decided in `spending.ts` only; days and
  months as arguments in `periods.ts` and `month-window.ts`; finding an
  account, category or payee by id or name in `named.ts`, which refuses
  a name that matches nothing or several. For nothing, its error lists close
  ones (`close-names.ts`), and never takes one.
- Filters by account, category, category group and payee, and their
  exclusions, are `filters.ts`'s: one name and one meaning in every tool
  ([decision 0041](../../docs/decisions/0041-one-set-of-filters-for-every-report.md)).
  A tool spreads `filterInput` in its input, filters rows with `filtersOf`,
  and answers with what was applied. A filtered total says what the filters
  left out.
- How a bank statement's lines meet an account's transactions, and what
  may be there already, is `statement-match.ts`'s alone
  ([decision 0039](../../docs/decisions/0039-a-statement-is-compared-and-its-missing-lines-added.md)).
- How a schedule is said in an answer is `schedule-line.ts`'s, and how a call
  names one, its amount and its dates, `schedule-input.ts`'s: what one tool
  answers, another takes as it is.
- An answer by month is held to a length by `answer-size.ts`.
- The day it is comes from the context (`today`), never from a clock in
  a tool, so a test chooses it.
- `BudgetAccess` (`budget-access.ts`) opens the budget for one read
  and closes it, over a `BudgetSource`: in the server, the person's
  workers (`src/principals/`), which also make a person's reads take
  turns, whoever asks.
