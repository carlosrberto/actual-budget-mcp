# Who sees your budget

Read this before you connect anything. The server shares your budget with an
AI company and, if you [enable `writes`](#what-write-tools-can-change), lets
its model change it.

- **Every answer goes to the company behind your AI app:** your accounts,
  balances, payees and transactions. This is true even when the server runs on
  your own machine.
- **On a shared server, you can read and change the budget of everyone you
  invite.** The server holds their Actual keys, and Actual has no read-only
  keys: you could use one without this server, even with writes off. Tell them
  before they give you one.
- **Your users' questions and answers go to their own AI company.** Tell them
  that too.
- **Questions, answers, keys, tokens and passwords are never logged.** See
  [what is logged](#server-logs).

## The enrollment page

[The enrollment page](enrolling.md) stores these in a database on your server,
for each user:

- **their Actual key for each budget,** and the budget's encryption password
  if it has one, encrypted with a key kept in another file;
- **who they are at the sign-in provider,** if they sign in at one: its address, their
  id there, and the name it gives (their name, username or email address);
- **with [passkeys](setup/passkeys.md), their account:** the name they chose, whether
  they are an admin, and for each passkey its public key, its name, where it is kept,
  and when it was added and last used. Your fingerprint and your face never leave your
  device. Of a recovery code or a link there is only a hash;
- **with [both](auth/oauth.md#have-both),** the two, and whether the provider's rule
  let them in when they last signed in there;
- each budget's Sync ID, the name they gave it, whether write tools are on in
  it, and when they added it and last changed something.

| who has | gets |
| --- | --- |
| the database, or a backup of it | who enrolled, their Sync IDs and what they call their budgets; no Actual key |
| the encryption key alone | nothing |
| both, as you do | everyone's Actual key, and so their budgets |
| an admin | each user's name and id, whether they are disabled, each budget's id in the log, whether its write tools are on, and since when. Never a key, a budget's name or its Sync ID. Admins can also turn write tools on or off, and stop a user |

**When a user removes a budget on the page, its key, name and Sync ID are
deleted** at once. Removing all of them deletes everything, unless an
admin disabled the user: then only the budgets go. With passkeys the account
stays, until an admin removes the user. A backup made before still
has it, encrypted, so they should revoke the key in Actual as well. The log
has the id that the server made for them, and never their name or who they are
at the provider.

## What write tools can change

Nothing by default. With [`writes` enabled](writes.md) for a budget:

- **Your AI app can change your transactions.** One at a time, it can add a
  transaction or a transfer between your accounts (making a payee, if asked),
  change a transaction (its account, day, amount, payee, notes or category)
  and delete one. It can also add up to 100 at once from a bank statement,
  mark up to 100 at once as cleared or uncleared, and reconcile an account,
  which locks its cleared transactions and dates it.
- **It can also change what you planned.** It can set what is budgeted for up
  to 100 categories in a month, or move part of it between two. It can create
  and delete [budget automations](tools.md#budget-automations), and apply them
  to a month, which replaces what is budgeted for the categories named. It can
  create a schedule, change its amount or dates, skip its next day, add its
  payment, and link a transaction to it or unlink it.
- **It can change your categories and their groups.** It can create one, rename
  it, hide it, move it, and delete it. When it deletes a category that has
  anything, the transactions, the budgeted amounts and the place in your rules go
  to [another category](tools.md#categories) that the call names.
- **It can change your rules.** It can create, change and delete the
  [rules](tools.md#changing-your-rules) that set the category, payee or notes of
  new transactions, whoever adds them. (Actual stores each schedule as a rule
  too, and changing a schedule updates that one.)
- **It can merge payees.** The transactions, rules and schedules of some go to
  [another](tools.md#merging-payees), and the merged ones are deleted. This can't
  be undone.
- **It can't change anything else.**
- **A deleted transaction can't be brought back** in Actual, only added
  again. The tool's answer, in your conversation, has what it was.
- **A deleted category can't be brought back either.** The answer has what its
  notes said, so the AI company sees them.
- **Adding an expected payment marks its schedule as paid.**
- **Automatic schedules** keep adding payments in Actual after they are
  created. A new schedule is automatic only if you ask for it.
- **Your rules in Actual can fill in a new transaction's category and notes,**
  and nothing else. The notes are part of the answer, so the AI company sees
  anything a rule writes there, such as an account's balance.
- **Moving a budgeted amount writes a line in the month's notes** in Actual,
  as its app does, with the two categories' names, the amount and the day.
- **Changes only reach the user's own budget,** with their own key. With
  [several budgets](principals.md#several-budgets-for-one-user), each call
  changes one budget, and only if `writes` is enabled for it.
- **Changes are saved to Actual** and visible to everyone sharing that budget,
  as if you had made them yourself.
- **Your AI app decides whether to ask you first.** The server marks which
  tools write, but can't verify that a user approved.
- **Text in the budget can mislead a model,** such as a payee or note from a
  bank import. Read each change before you allow it.

## Bank statements

- **The statement itself goes to the AI company,** like anything you give the
  app. This server only gets the day and amount of each line, and the details
  of the transactions you agree to add.
- **Neither is logged,** as for every tool: only the ids of what was added.

## Server logs

A line for each event, with:

- the user: their id in the principals file, the one made for them when they
  [enrolled](#the-enrollment-page), or `default`;
- which of their budgets: a short code made from its Sync ID, never its name;
- the tool, the outcome and how long it took.

**A change has a line of its own** (`write`), with the ids of what it touched:

- the transaction. Of a transfer it made, both sides; of several marked
  cleared or uncleared, each one that changed; of several added from a
  statement, each one;
- an account it reconciled, the categories and groups it made, changed or
  deleted, the categories whose budgeted amount or automations it changed, a
  rule it made, changed or deleted, a schedule it changed, paid or made, the
  payees it merged and the one kept, and the payee if it made one;
- the account, payee, category and schedule that a change took away.

They are random-looking codes that say nothing by themselves, but find the row
for whoever has the budget. Some importers use other ids. Those are logged as a
hash or, when the change wasn't confirmed, only as `not-a-uuid`.

Previous amounts, days and notes are only in the tool's answer. When a delete's
answer was lost, the log has the transaction's id alone, also after a repeat
finds it deleted. When the server couldn't look for a schedule, or used nothing
from your rules, the line gives the reason as a fixed word. It never includes
what a rule says.

## Who can access what

| who | what they can reach |
| --- | --- |
| the AI company | every answer a tool gave, and the conversation; with writes on, its model proposes the changes |
| you, on a shared server | each user's whole budget, and you can change it, with their Actual key; so can anyone with a copy of your files |
| anyone with a user's access token | that user's budget, through this server, [changes](#what-write-tools-can-change) too if writes are on for it, until you revoke the token. One that the provider gave can't be revoked here: it works until it expires, or until you take the user off the server. One that [this server gave](auth/oauth.md) ends when its app is disconnected |
| the sign-in provider's administrator, or anyone with a user's account there | that user's budget, through this server, changes too if writes are on for it: they can sign in as the user, unless the user unlinked that account |
| anyone who can use a user's passkey, or has one of their recovery codes | the same |
| anyone with an Actual key | that budget, and they can change it, until the key is revoked |
| the operator of an OAuth proxy in front | the answers that pass through it, and the tokens it holds |
| the other users of the server | nothing of each other's: [how that is kept](how-it-works.md#where-secrets-are-kept). But where a budget is given to a group (below), everyone in it reads that budget, and changes it if writes are on for it |

**A budget given to a group.** You can have the server know users by a
[group](auth/oidc.md#identifying-users) at the sign-in provider. Everyone in
the group is then one user to the server: they read the same budget, with the
same Actual key, and the log names the group's entry, not who asked, nor who
made a change. Anyone who manages the group can give others access to the
budget.

What each company keeps is in its own terms, which change. The notes below
link to them.

## Claude Code

- **The answers go to the model Claude Code uses:** Anthropic's, or another
  company's if you configured it so.
- **Your key, or your access token, is in plain text** in its configuration
  (`~/.claude.json`, or `.claude.json` in `CLAUDE_CONFIG_DIR` if you set it).
  Anyone who can read your files can read it. The guide for [your
  computer](setup/on-your-computer.md) keeps the key out of it, in a file of
  its own.
- **Your conversations stay on your disk,** tool answers included, [in plain
  text](https://code.claude.com/docs/en/claude-directory.md#plaintext-storage)
  under `~/.claude/projects/` (in `CLAUDE_CONFIG_DIR` if you set it), for 30
  days by default (`cleanupPeriodDays`, at least 1). Sessions of the desktop
  app are kept longer. `CLAUDE_CODE_SKIP_PROMPT_HISTORY` turns that off.
- **It keeps the server's log** too, in its own cache, when it runs the
  server on your computer.
- **At Anthropic:** on a Free, Pro, Max or Ultra plan, 30 days, or up to 5
  years if you let your data improve its models; 30 days on commercial
  terms ([Data usage](https://code.claude.com/docs/en/data-usage)).

## Claude Desktop, on your own computer

This is for the setup [Running it locally](setup/on-your-computer.md). If
Claude Desktop uses a server at an address, read the next section instead.

- **Claude Desktop starts actual-budget-mcp on your computer** ([its
  docs](https://modelcontextprotocol.io/docs/develop/connect-local-servers)).
  Anthropic's servers don't call it, and there is no token for them to keep.
  Your Actual key stays in its own file.
- **The answers still go to Anthropic,** as part of your conversation. How long
  it keeps a chat, and what it may train on, is as in the next section. What it
  says about raw content from connectors covers local MCP servers too.
- **The server's log is on your disk,** in Claude Desktop's [own
  folder](troubleshooting.md#an-app-on-your-own-computer).

## claude.ai and the Claude apps

This is for a server at an address, which is also how the desktop app uses one
you added on claude.ai.

- **Your token,** pasted or got by signing in, **is stored by Anthropic,**
  encrypted ([its
  docs](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp)),
  and Anthropic's servers call this one.
- **On a Free, Pro, Max or Ultra plan,** a chat you delete is removed from
  Anthropic's storage within 30 days, but ([How long do you store my
  data?](https://privacy.claude.com/en/articles/10023548-how-long-do-you-store-my-data)):
  - if you let your chats improve its models, it may keep them,
    de-identified, for up to 5 years;
  - if its safety systems flag a chat, it keeps what was asked and
    answered for up to 2 years, and their scores for up to 7;
  - what you send as feedback (thumbs up or down) is kept for 5 years.
- **On a Team or Enterprise plan,** other terms apply: that page is about
  the personal plans.
- **Training:** if you let your chats improve its models, Anthropic says that
  this [leaves out raw content from
  connectors](https://privacy.claude.com/en/articles/10023580-is-my-data-used-for-model-training),
  MCP servers included, but not what is copied into the conversation. Claude's
  own replies, which repeat your numbers, are part of the conversation. You
  can turn this off in Claude's privacy settings.

## ChatGPT

- **OpenAI's servers call this one,** and hold the token you got by signing
  in.
- **Your chats are kept until you delete them,** then removed within 30 days,
  with exceptions ([Chat and file
  retention](https://help.openai.com/en/articles/8983778-chat-and-file-retention-in-chatgpt)).
- **Training:** on a Free, Plus, Go or Pro plan, OpenAI [may train on what
  connected apps
  return](https://help.openai.com/en/articles/11487775-connected-apps-in-chatgpt)
  if the setting **Improve the model for everyone** is on. On Business,
  Enterprise and Edu it doesn't by default.
- **In an Enterprise or Edu workspace,** conversations, those using apps
  included, are [available to the
  organization](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)
  through OpenAI's Compliance API.

## Stop using it

1. [Revoke your key in Actual](actual-key.md#keeping-the-key-safe). Access
   stops at once, for everyone using that key.
2. Stop the server, or remove your entry from it. With [the enrollment
   page](enrolling.md), remove your key there.
3. Remove the server from your AI app:
   [Claude Code](clients/claude-code.md#changing-or-removing-it), or your
   connectors in claude.ai or ChatGPT.
4. Delete the conversations you don't want kept.

**When one of your users stops,** follow [Invite and remove
users](inviting.md). They revoke their own key in
Actual, which works at once, even without you.
