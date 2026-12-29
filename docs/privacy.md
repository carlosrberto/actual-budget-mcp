# Who sees your budget

Read this before you connect anything. The server shows your budget to an AI
company and, if you [turn changes on](#what-a-write-changes), lets its model
make them.

- **What a tool returns goes to the company behind your AI app.** The answers
  (your accounts, balances, payees, transactions) are sent there. Running the
  server on your own machine changes where it runs, not where its answers go.
- **On a shared server, you can read and change the budget of everyone you
  invite.** The server holds their Actual keys, and Actual has no read-only
  keys: you could use one without this server, even with writes off. Tell them
  before they give you one.
- **What your users ask goes to their own AI company,** as yours does. Tell
  them that too.
- **What is asked and answered is never in the server's log,** and nor is a
  key, a token or a password: [what is there](#what-the-server-logs).

## If your users enroll on the page

[The enrollment page](enrolling.md) stores these in a database on your server,
for each user:

- **their Actual key for each budget,** and the budget's encryption password
  if it has one, encrypted with a key kept in another file;
- **who they are at the sign-in provider:** its address, their id there, and
  the name it gives (their name, username or email address);
- each budget's Sync ID, the name they gave it, whether write tools are on in
  it, and when they added it and last changed something.

| who has | gets |
| --- | --- |
| the database, or a backup of it | who enrolled, their Sync IDs and what they call their budgets; no Actual key |
| the encryption key alone | nothing |
| both, as you do | everyone's Actual key, and so their budgets |
| a page admin | each user's name and id, whether they are disabled, each budget's id in the log and whether its write tools are on, and since when. Not a key, a budget's name or its Sync ID; but they can turn write tools on or off in each, and stop a user |

**When a user removes a budget on the page, its key, name and Sync ID are
deleted** at once. Removing all of them deletes everything, unless a page
admin disabled the user: then only the budgets go. A backup made before still
has it, encrypted, so they should revoke the key in Actual as well. The log
has the id that the server made for them, and never their name or who they are
at the provider.

## What a write changes

Nothing, unless you [turn writes on](writes.md) for that budget: they are off
for everyone by default. With them on, through this server:

- **Your AI app can change your transactions.** One at a time, it can add a
  transaction or a transfer between your accounts (making a payee, if asked),
  change a transaction (its account, day, amount, payee, notes or category)
  and delete one. It can also add up to 100 at once from a bank statement,
  mark up to 100 at once as cleared or uncleared, and reconcile an account,
  which locks its cleared transactions and dates it.
- **It can also change what you planned.** It can set what is budgeted for up
  to 100 categories in a month, or move part of it between two. It can create
  a schedule, change its amount or dates, skip its next day, add its payment,
  and link a transaction to it or unlink it.
- **It can't change anything else** of your accounts, your budget or your
  schedules, nor your categories or rules, except that a schedule is a rule in
  Actual, which these change with it.
- **A deleted transaction can't be brought back** in Actual, only added
  again. The tool's answer, in your conversation, has what it was.
- **Adding one marks a schedule as paid** when it is the payment your
  schedule expects.
- **A schedule that posts by itself** goes on adding payments, in Actual,
  after the call that created it. It does so only if the call asked for it.
- **Adding one may take its category and notes from your rules** in Actual,
  when the call leaves them out, and nothing else they would do is done. What
  a rule writes in the notes comes back in the answer, and so reaches the AI
  company: an account's balance too, if the rule puts it there.
- **Moving a budgeted amount writes a line in the month's notes** in Actual,
  as its app does, with the two categories' names, the amount and the day.
- **Only in the budget of whoever asks,** with their own key. With [several
  budgets](principals.md#several-budgets-for-one-user), only in those where
  you turned writes on, and only in the one the call names.
- **What you ask it to save is sent to Actual,** and seen by everyone who
  shares that budget, as if you had typed it in the app.
- **Whether you are asked first is up to your AI app.** The server tells
  it which tools write; it can't see whether a user said yes.
- **Text in the budget can mislead a model,** such as a payee or a note that
  came with a bank import. Read what the app is about to do before you allow
  it.

## A bank statement

- **The statement itself goes to the AI company,** as anything you give the
  app does. This server gets each line's day and amount, never the bank's
  text, and then what you agree to add: those days and amounts, with the
  payees, categories and notes the app chose.
- **Neither is logged,** as for every tool: only the ids of what was added.

## What the server logs

A line for each event, with:

- the user: their id in the principals file, the one made for them when they
  [enrolled](#if-your-users-enroll-on-the-page), or `default`;
- which of their budgets: a short code made from its Sync ID, never its name;
- the tool, the outcome and how long it took.

**A change has a line of its own** (`write`), with the ids of what it touched:

- the transaction. Of a transfer it made, both sides; of several marked
  cleared or uncleared, each one that changed; of several added from a
  statement, each one;
- an account it reconciled, the categories whose budgeted amount it changed, a
  schedule it changed, paid or made, and the payee if it made one;
- the account, payee, category and schedule that a change took away.

They are random-looking codes that say nothing by themselves, but find the row
for whoever has the budget. An id that isn't such a code, as an importer may
give, is logged as its hash; when the change wasn't confirmed, only as
`not-a-uuid`, as it may be no transaction's id.

What an amount, a day or a note was before is only in the tool's answer. When
a delete's answer was lost, the log has the transaction's id alone, also after
a repeat finds it deleted. When no schedule could be looked for, the line says
why, by a fixed word. So it does when nothing was taken from your rules, and
never what a rule says.

## Who can do what

| who | what they can reach |
| --- | --- |
| the AI company | every answer a tool gave, and the conversation; with writes on, its model proposes the changes |
| you, on a shared server | each user's whole budget, and you can change it, with their Actual key; so can whoever steals a copy of your files |
| whoever has a user's access token | that user's budget, through this server, [changes](#what-a-write-changes) too if writes are on for it, until you revoke the token. One got by signing in can't be revoked here: it works until it expires, or until you take the user off the server |
| whoever runs the sign-in provider, or has a user's account there | that user's budget, through this server, changes too if writes are on for it: they can sign in as the user |
| whoever has an Actual key | that budget, and they can change it, until the key is revoked |
| whoever runs an OAuth proxy in front | the answers that pass through it, and the tokens it holds |
| the other users of the server | nothing of each other's: [how that is kept](how-it-works.md#who-holds-which-secret). But where a budget is given to a group (below), everyone in it reads that budget, and changes it if writes are on for it |

**A budget given to a group.** You can have the server know users by a
[group](auth/oidc.md#what-says-who-a-user-is) at the sign-in provider.
Everyone in the group is then one user to the server: they read the same
budget, with the same Actual key, and the log names the group's entry, not who
asked, nor who made a change. Whoever can add users to the group can give them
the budget.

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
  days by default (`cleanupPeriodDays`; 1 at least). Sessions of the desktop
  app are kept longer. `CLAUDE_CODE_SKIP_PROMPT_HISTORY` turns that off.
- **It keeps the server's log** too, in its own cache, when it runs the
  server on your computer.
- **At Anthropic:** on a Free, Pro, Max or Ultra plan, 30 days, or up to 5
  years if you let your data improve its models; 30 days on commercial
  terms ([Data usage](https://code.claude.com/docs/en/data-usage)).

## Claude Desktop, on your own computer

This is for the setup [On your computer](setup/on-your-computer.md). If Claude
Desktop uses a server at an address, read the next section instead.

- **Claude Desktop starts actual-budget-mcp on your computer** ([its
  docs](https://modelcontextprotocol.io/docs/develop/connect-local-servers)).
  Anthropic's servers don't call it, and there is no token for them to keep.
  Your Actual key stays in its own file.
- **The answers still go to Anthropic,** as part of your conversation. How long
  it keeps a chat, and what it may train on, is as in the next section. What it
  says of raw content from connectors covers local MCP servers too.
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

## Stopping

1. [Revoke your key in Actual](actual-key.md#what-to-know-about-the-key).
   It stops at once, whoever holds it. Nobody else has to do anything.
2. Stop the server, or take your entry off it. With [the enrollment
   page](enrolling.md), remove your key there.
3. Remove the server from your AI app:
   [Claude Code](clients/claude-code.md#changing-or-removing-it), or your
   connectors in claude.ai or ChatGPT.
4. Delete the conversations you don't want kept.

**When one of your users stops,** follow [the steps for access
tokens](auth/tokens.md#when-a-user-leaves) or [for
sign-in](auth/oidc.md#when-a-user-leaves). They revoke their own key in
Actual, which works at once, even without you.
