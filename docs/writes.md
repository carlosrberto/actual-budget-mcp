# Let it change a budget

The server only reads until you turn changes on, for one budget at a time.
With them on, an AI app can add a transaction, move budgeted money, reconcile
an account and [more](tools.md#the-tools-that-change-a-budget).

## Before you turn it on

> [!WARNING]
> **There is no undo, and the server can't make the app ask you first.** Don't
> choose "always allow" in your AI app for the tools that change your budget.
> Try them first on a budget you can afford to get wrong.

- **What was there before is in the answer.** After a change, it says what the
  value was. To undo it, ask the app to put that back. A deleted transaction
  can only be added again, as a new one: Actual has no way to bring it back.
  The answer says all of what it was.
- **Keep your app's own question on.** The server tells the model to say what
  will change and wait for your yes. It can enforce neither that nor the app's
  own question. A model can forget to ask. It can also be misled by text in
  your budget, such as a note on a transaction. The question that your AI app
  asks before it uses a tool is the one that a model can't skip.
- **If the budget is someone else's, tell them both of these first.** They are
  the one who says yes in the app.

## Turn it on

| the budget is | what to do |
| --- | --- |
| in `principals.json`, as the guides make it | add `"writes": true`, as below, and restart |
| one of [several of a user's](principals.md#several-budgets-for-one-user) | the same, in each budget that may be changed |
| of a user who [added their own key on the page](enrolling.md) | a page admin does it on the page, with no restart |
| in your app's configuration, [with no file](settings.md#a-single-user-with-no-files) | set `ACTUAL_WRITES=true` there, and restart the app |

Open the file, on the computer or the server where actual-budget-mcp runs:

```sh
nano ~/actual-budget-mcp-files/config/principals.json
```

`"writes": true` goes in the entry of that user:

```json
{
  "id": "user-a",
  "serverUrl": "https://actual.example.com",
  "syncId": "00000000-0000-0000-0000-000000000000",
  "apiKeyFile": "secrets/user-a-actual-key",
  "writes": true
}
```

`true` has no quotes, and the line above it ends with a comma. In `nano`,
**Ctrl+O** and Enter save, and **Ctrl+X** closes. Then restart:

- **On your computer:** close the AI app completely, and open it again. In
  Claude Code or Codex, start a new session.
- **On a server:** `docker compose restart actual-budget-mcp`, in the folder of
  `compose.yaml`.

**To check it,** first see that the app has the new tools, which changes
nothing. In any app, ask:

> Which tools of actual-budget-mcp do you have?

`create_transaction` should be among them. Two apps also list them: Claude
Code in `/mcp`, in the server's menu, and Claude Desktop under **+**,
**Connectors**, **Manage connectors**.

Then ask for something small, with the name of one of your accounts:

> Add 1.00 at Test Shop today, from Everyday Account.

The app should say what it will add, and ask you first. **Say no
there:** you have seen what you wanted, and nothing is added. If it did add
it, ask it to delete that transaction.

If the tools aren't there, have it read the tools again: in most
apps, start a new conversation or connect again.

## Turn it off

Take the line out and restart, or have a page admin turn it off. Without it
the tools aren't there, and a call to one is refused.

With several budgets, the tools appear as soon as one budget allows changes,
and refuse a change in any other.

## What next

- [What to ask](tools.md#what-to-ask), with examples.
- [What each tool does and refuses](tools.md#how-a-change-is-made).
- [What a change can touch](privacy.md#what-a-write-changes), and what is
  logged.
