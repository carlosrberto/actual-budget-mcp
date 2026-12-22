# 0018. A tool is named verb first, and its verb says what it may do

Date: 2026-12-22
Status: accepted

## Context

Ten tools had grown two ways of being named: some by a verb
(`list_accounts`), some by what they answer (`net_worth`). With tools that
change the budget coming, a name has to say more: a model picks a tool by
its name and description, and a person approving a call may see little
else. A name is also costly to change once released, as clients keep
permissions by it. Until now only `list_accounts` has been released.

## Decision

- **`<verb>_<noun>`, in snake_case,** the noun plural for a collection
  and singular for one thing.
- **Six verbs:** `list`, `search` and `get` read; `create`, `update` and
  `delete` write. `update_<thing>_<field>` changes that field alone.
  Another verb needs a new decision.
- **The verb decides the hints** `readOnlyHint` and `destructiveHint`;
  `idempotentHint` is each tool's own.
- **A test holds every tool to it.** The rule itself, with what each verb
  means, is in [tool-names.md](../tool-names.md).

## Alternatives

- **Leave reports named by what they answer.** Shorter, but then a name
  without a verb has to be known to be a read.
- **A verb for each change,** as in `categorize_transaction`. It reads
  well, and says nothing of what else it touches or whether it replaces
  something.

## Consequences

- Five tools were renamed before their first release:
  `list_schedules`, `list_budget_months`, `get_spending_summary`,
  `get_category_trend` and `get_net_worth`.
- A tool that doesn't fit a verb is a sign that it does two things.
