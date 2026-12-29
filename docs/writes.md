# Allow the MCP to change your budget

The MCP server is read-only by default. `writes` must be enabled for each
budget you want it to change. Your AI app can then add transactions, move
budgeted money, reconcile accounts and [more](tools.md#write-tools).

## Before you turn it on

> [!WARNING]
> **There is no undo, and the server can't make the app ask you first.** Don't
> choose "always allow" in your AI app for the write tools. Try them first on
> a budget you can afford to get wrong.

- **Answers show the previous values.** To undo a change, ask the app to
  restore them. Actual can't recover a deleted transaction, but the answer has
  all its details, so you can add it again.
- **Keep your app's permission prompt on.** The server tells the model to
  explain each change and wait for your yes, but a model can forget, or be
  misled by text in your budget, such as a note on a transaction. It can't
  skip your app's own permission prompt.
- **For someone else's budget, tell them both of these first.** They approve
  the changes in their own app.

## Turn it on

| the budget is | what to do |
| --- | --- |
| in `principals.json`, as the guides make it | add `"writes": true`, as below, and restart |
| one of [several for the same user](principals.md#several-budgets-for-one-user) | the same, in each budget you want to change |
| added by its user [on the enrollment page](enrolling.md) | a page admin enables it on the page, with no restart |
| in your app's configuration, [with no file](settings.md#a-single-user-with-no-files) | set `ACTUAL_WRITES=true` there, and restart the app |

Open `principals.json` where the MCP server runs. On your computer:

```sh
nano ~/.config/actual-budget-mcp/principals.json
```

On a server set up with a guide:

```sh
nano ~/actual-budget-mcp-files/config/principals.json
```

Add `"writes": true` to the user's entry:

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

**To check it,** first ask your app for its tools:

> Which tools of actual-budget-mcp do you have?

`create_transaction` should be among them. Two apps also list them: Claude
Code in `/mcp`, in the server's menu, and Claude Desktop under **+**,
**Connectors**, **Manage connectors**.

Then try a small change, with the name of one of your accounts:

> Add 1.00 at Test Shop today, from Everyday Account.

The app should describe the transaction and ask you first. **Say no,** and
nothing is added. If it added the transaction without asking, ask it to delete
it.

If the tools are missing, start a new conversation or reconnect the server.

## Turn it off

Remove the line and restart, or have a page admin turn it off. The write tools
disappear, and any call to them is refused.

With several budgets, the write tools appear once one budget allows changes.
They refuse to change the others.

## Next steps

- [Example questions](tools.md#example-questions)
- [How changes work](tools.md#how-changes-work), and what each tool refuses
- [What write tools can change](privacy.md#what-write-tools-can-change), and
  what is logged
