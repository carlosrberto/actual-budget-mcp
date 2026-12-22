# Privacy

Read this before you connect anything: the server shows your budget to an
AI provider, and with [writes on](#what-a-write-changes) lets it make
changes.

- **What a tool returns goes to your AI provider.** The answers (your
  accounts, balances, payees, transactions) are sent to the company
  whose model you are talking to. Running the server on your own machine
  changes where it runs, not where its answers go.
- **Over HTTP, whoever runs the server can read everyone's budget** it
  serves, **and change it:** it holds their keys, and Actual has no
  read-only ones. Whether this server writes or not, they could use a
  key without it. Use one run by someone you trust with that.
- **What is asked and answered is never in the server's log.** It names
  the event, the person (their id in the principals file, or `default`),
  the tool, the outcome and how long it took; never a key, a token or a
  password. A change has a line of its own (`write`), with the ids of the
  transaction, and of the payee if it made one: random-looking codes that
  say nothing by themselves, but find the row for whoever has the budget.
  An id that isn't such a code, as an importer may give, is logged as its
  hash; when the change wasn't confirmed, only as `not-a-uuid`, as it may
  be no transaction's id.

## What a write changes

Nothing, unless whoever runs the server
[turned writes on](../README.md#letting-it-change-a-budget) for you: they
are off for everyone by default. With them on, through this server:

- **Your AI client can,** one at a time, add a transaction to one of your
  accounts (making its payee, if asked) and change the category of a
  transaction. It can't delete anything, or change an amount, an account,
  the budgeted amounts or your rules.
- **Only in your own budget,** with your own key.
- **What you ask it to save is sent to Actual,** and seen by everyone who
  shares that budget, as if you had typed it in the app.
- **Whether you are asked first is up to your client.** The server tells
  it which tools write; it can't see whether a person said yes.
- **Text in the budget can mislead a model,** such as a payee or a note
  that came with a bank import. Read what the client is about to do before
  you allow it.

## Who can do what

| who | what they can reach |
| --- | --- |
| your AI provider | every answer a tool gave, and your conversation; with writes on, its model proposes the changes |
| whoever runs the server over HTTP | your whole budget, and they can change it, with your Actual key; so can whoever steals a copy of their files |
| whoever has your token | your budget, through this server, [changes](#what-a-write-changes) too if writes are on for you, until the token is revoked, or expires if you sign in for it |
| whoever runs the provider you sign in at, or has your account there | your budget, through this server, changes too if writes are on for you: they can sign in as you |
| whoever has your Actual key | that budget, and they can change it, until the key is revoked |
| whoever runs an OAuth proxy in front | the answers that pass through it, and the tokens it holds |
| the others on the same server | nothing of yours: [how that is kept](how-it-works.md#who-holds-which-secret). But where a budget is given to a group (below), everyone in it reads that budget, and changes it if writes are on for it |

**A budget given to a group.** Whoever runs the server can have it know
people by a [group](auth/oidc.md#set-it-up) at the provider they sign in
at. Everyone in the group is then one person to the server: they read the
same budget, with the same Actual key, and the log names the group's entry,
not who asked, nor who made a change. Whoever can add people to the group can give them the
budget.

What each provider keeps is in its own terms, which change. The notes
below were read on 2026-12-22, and link to where.

## Claude Code

- **The answers go to the model Claude Code uses:** Anthropic's, or the
  provider you configured it to use.
- **Your key, or a token you were given, is in plain text** in its configuration
  (`~/.claude.json`, or `.claude.json` in `CLAUDE_CONFIG_DIR` if you set
  it). Anyone who can read your files can read it. Over stdio, a
  [principals file](auth/stdio.md#keeping-the-key-out-of-the-clients-configuration)
  keeps the key out of it.
- **Your conversations stay on your disk,** tool answers included,
  [in plain text](https://code.claude.com/docs/en/claude-directory.md#plaintext-storage)
  under `~/.claude/projects/` (in `CLAUDE_CONFIG_DIR` if you set it), for
  30 days by default (`cleanupPeriodDays`; 1 at least). Sessions of the
  desktop app are kept longer.
  `CLAUDE_CODE_SKIP_PROMPT_HISTORY` turns that off.
- **It keeps the server's log** too, in its own cache, when it runs the
  server over stdio.
- **At Anthropic:** on a Free, Pro, Max or Ultra plan, 30 days, or up to 5
  years if you let your data improve its models; 30 days on commercial
  terms ([Data usage](https://code.claude.com/docs/en/data-usage)).

## claude.ai and the Claude apps

- **Your token,** pasted or got by signing in, **is stored by Anthropic,**
  encrypted
  ([its docs](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp)),
  and Anthropic's servers call this one.
- **On a Free, Pro, Max or Ultra plan,** a chat you delete is removed
  from Anthropic's storage within 30 days, but
  ([How long do you store my data?](https://privacy.claude.com/en/articles/10023548-how-long-do-you-store-my-data)):
  - if you let your chats improve its models, it may keep them,
    de-identified, for up to 5 years;
  - if its safety systems flag a chat, it keeps what was asked and
    answered for up to 2 years, and their scores for up to 7;
  - what you send as feedback (thumbs up or down) is kept for 5 years.
- **On a Team or Enterprise plan,** other terms apply: that page is about
  the personal plans.
- **Training:** if you let your chats improve its models, Anthropic says
  that this
  [leaves out raw content from connectors](https://privacy.claude.com/en/articles/10023580-is-my-data-used-for-model-training),
  MCP servers included, but not what is copied into the conversation.
  Claude's own replies, which repeat your numbers, are part of the
  conversation. You can turn this off in Claude's privacy settings.

## ChatGPT

- **OpenAI's servers call this one,** and hold the token you got by signing
  in.
- **Your chats are kept until you delete them,** then removed within 30
  days, with exceptions
  ([Chat and file retention](https://help.openai.com/en/articles/8983778-chat-and-file-retention-in-chatgpt)).
- **Training:** on a Free, Plus, Go or Pro plan, OpenAI
  [may train on what connected apps return](https://help.openai.com/en/articles/11487775-connected-apps-in-chatgpt)
  if the setting **Improve the model for everyone** is on. On
  Business, Enterprise and Edu it doesn't by default.
- **In an Enterprise or Edu workspace,** conversations, those using apps
  included, are
  [available to the organization](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)
  through OpenAI's Compliance API.

## Stopping

1. [Revoke your key in Actual](actual-key.md#what-to-know-about-the-key).
   It stops at once, whoever holds it. Nobody else has to do anything.
2. Have your token revoked, if you were given one: whoever runs the server
   does it. If you sign in, have them take you off the server's list.
3. Remove the server from your client:
   [Claude Code](clients/claude-code.md#changing-or-removing-it), or your
   connectors in claude.ai or ChatGPT.
4. Delete the conversations you don't want kept.
