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
- **A deleted category can't be undone at all.** Its transactions and budgeted
  amounts join another category's, and nothing tells them apart afterwards.
  [Hide it](tools.md#categories) instead if you're not sure.
- **Keep your app's permission prompt on.** The server tells the model to
  explain each change and wait for your yes, but a model can forget, or be
  misled by text in your budget, such as a note on a transaction. It can't
  skip your app's own permission prompt.
- **For someone else's budget, tell them both of these first.** They approve
  the changes in their own app.

## Turn it on

Follow the section for your setup, then [check it](#check-it):

- [On your computer](#on-your-computer)
- [On a server, with access tokens](#on-a-server-with-access-tokens)
- [On a server, with passkeys or sign-in](#on-a-server-with-passkeys-or-sign-in)

### On your computer

1. Run the setup again:

   **Homebrew**

   ```sh
   actual-budget-mcp setup
   ```

   **npm**

   ```sh
   npx -y @carlosrberto/actual-budget-mcp@latest setup
   ```
2. Choose **Change a budget**, then **Let your AI app change it**, and say yes.
3. Close the AI app completely, and open it again. In Claude Code or Codex,
   start a new session.

If your app's configuration has [all the settings and no
file](settings.md#a-single-user-with-no-files), set `ACTUAL_WRITES=true` there
instead.

### On a server, with access tokens

1. On the server, open `principals.json`:

   ```sh
   cd ~/actual-budget-mcp-files
   nano config/principals.json
   ```
2. Add `"writes": true` to [the user's entry](#the-line-in-principalsjson), and
   save.
3. Restart the server:

   ```sh
   docker compose restart actual-budget-mcp
   ```

### On a server, with passkeys or sign-in

1. Open `/enroll` on your server, such as `https://mcp.example.com/enroll`, and
   sign in.
2. Open **Users**, in the menu. Only [admins](enrolling.md#users) see it, and
   the guide makes you one.
3. Turn on the switch beside the budget: it then says **Read and write**. The
   list shows budgets by id, `b-` and 12 characters, and not by name. Each user
   can see which id is which on their own page, under **Budgets**, then
   **Details**.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/users-dark.png">
  <img alt="The page Users: a table with each user's state, their budgets with a switch for the write tools, and Remove" src="images/users-light.png">
</picture>

Nothing needs a restart. If you list your users in `principals.json` instead of
using the page, follow the steps for access tokens instead.

### The line in `principals.json`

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
**Ctrl+O** and Enter save, and **Ctrl+X** closes. With [several
budgets](principals.md#several-budgets-for-one-user), the line goes in each
budget you want to change.

## Check it

First ask your app for its tools:

> Which tools of actual-budget-mcp do you have?

`create_transaction` should be among them. Claude Code also lists them in
`/mcp`, in the server's menu, and Claude Desktop under **+**, **Connectors**,
**Manage connectors**.

Then try a small change, with the name of one of your accounts:

> Add 1.00 at Test Shop today, from Everyday Account.

The app should describe the transaction and ask you first. **Say no,** so that
nothing is added. If it added the transaction without asking, ask it to delete
it.

If the tools are missing, start a new conversation or reconnect the server.

## Turn it off

On your computer, run the setup again, and choose **Change a budget**, then
**Make it read-only**. On a server, turn off the budget's switch in **Users**,
or remove the line from `principals.json`. If you edited the file, restart the
server. On your computer, restart the app. The write tools disappear, and any
call to them is refused.

With several budgets, the write tools appear once one budget allows changes.
They refuse to change the others.

## Next steps

- [What you can ask](examples.md)
- [How changes work](tools.md#how-changes-work), and what each tool refuses
- [What write tools can change](privacy.md#what-write-tools-can-change), and
  what is logged
