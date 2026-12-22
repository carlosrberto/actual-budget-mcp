# Privacy

Read this before you connect anything: the server never changes your
budget, but it does show it to an AI provider.

- **What a tool returns goes to your AI provider.** The answers (your
  accounts, balances, payees, transactions) are sent to the company
  whose model you are talking to. Running the server on your own machine
  changes where it runs, not where its answers go.
- **Over HTTP, whoever runs the server can read everyone's budget** it
  serves: it holds their keys. Use one run by someone you trust with
  that.
- **What is asked and answered is never in the server's log.** It names
  the event, the person (their id in the principals file, or `default`),
  the tool, the outcome and how long it took; never a key, a token or a
  password.

## Who can read what

| who | what they can read |
| --- | --- |
| your AI provider | every answer a tool gave, and your conversation |
| whoever runs the server over HTTP | your whole budget, with your Actual key; a stolen copy of their files can too |
| whoever has your token | your budget, through this server, until the token is revoked |
| whoever has your Actual key | that budget, and they can change it, until the key is revoked |
| whoever runs an OAuth proxy in front | the answers that pass through it, and the tokens it holds |
| the others on the same server | nothing of yours: [how that is kept](how-it-works.md#who-holds-which-secret) |

What each provider keeps is in its own terms, which change. The notes
below were read on 2026-12-22, and link to where.

## Claude Code

- **The answers go to the model Claude Code uses:** Anthropic's, or the
  provider you configured it to use.
- **Your key or token is in plain text** in its configuration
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

- **Your token is stored by Anthropic,** encrypted
  ([its docs](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp)),
  and Anthropic's servers call this one.
- **Your chats are kept until you delete them,** then removed within 30
  days
  ([How long do you store my data?](https://privacy.claude.com/en/articles/10023548-how-long-do-you-store-my-data)).
- **Training:** if you let your chats improve its models, Anthropic says
  that this
  [leaves out raw content from connectors](https://privacy.claude.com/en/articles/10023580-is-my-data-used-for-model-training),
  MCP servers included, but not what is copied into the conversation.
  Claude's own replies, which repeat your numbers, are part of the
  conversation. You can turn this off in Claude's privacy settings.

## ChatGPT

- **OpenAI's servers call this one,** through the proxy that ChatGPT needs
  for now.
- **Your chats are kept until you delete them,** then removed within 30
  days, with exceptions
  ([Chat and file retention](https://help.openai.com/en/articles/8983778-chat-and-file-retention-in-chatgpt)).
- **Training:** on a Free, Plus, Go or Pro plan, OpenAI
  [may train on what connected apps return](https://help.openai.com/en/articles/11487775-connected-apps-in-chatgpt)
  if **Improve the model for everyone** is on, in **Data controls**. On
  Business, Enterprise and Edu it doesn't by default.
- **In a company's workspace,** an administrator may be able to read
  conversations.

## Stopping

1. [Revoke your key in Actual](actual-key.md#what-to-know-about-the-key).
   It stops at once, whoever holds it. Nobody else has to do anything.
2. Have your token revoked, if you have one: whoever runs the server does
   it.
3. Remove the server from your client:
   [Claude Code](clients/claude-code.md#changing-or-removing-it), or your
   connectors in claude.ai or ChatGPT.
4. Delete the conversations you don't want kept.
