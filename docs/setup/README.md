# Choose your setup

Where is the AI app you want to use?

| your AI app is | set it up | what you need |
| --- | --- | --- |
| **on your computer:** Claude Code, Claude Desktop, Codex, the ChatGPT desktop app, Cursor, VS Code | [On your computer](on-your-computer.md) | Node 26 |
| **Claude Code, on several computers** | [On a server, with access tokens](tokens.md) | a machine that is always on, with Linux and Docker; a domain name you own; ports 80 and 443 open to it from the internet |
| **on the web or your phone:** ChatGPT on the web, claude.ai, the Claude apps | [On a server, with sign-in](sign-in.md) | the same, and about 1 GB of memory for the sign-in provider that the guide sets up |

For all of them you need an Actual server of version 26.12 or later.

**Not sure?** Start on your computer. It is the shortest, and you can move to
a server later.

**Two people with a laptop each don't need a server:** each follows [On your
computer](on-your-computer.md). **Nor do you, with two computers:** follow it
on each, which then has a key file of its own. Or set up one server for both.

**Would you rather have an AI agent do it?** [Give it this](agent.md).

## The two on a server

- **An access token** is a long random password that you create. The AI app
  sends it with every question, so the server knows whose budget to open.
- **With sign-in,** you use your account at a *sign-in provider*, a service
  that has the accounts, in your browser. There is no token to copy.

claude.ai and the Claude apps can use [an access token
too](../clients/claude.md#with-a-token-on-a-personal-plan), on a personal plan.

**You can invite others later.** You set the server up for yourself first, and
each guide ends with how to invite someone. Each reaches only their own
budgets. As the server holds their Actual keys, you could read and change
those budgets: [tell them](../privacy.md).

## Whichever you choose

- **It only reads,** until you [let it change a budget](../writes.md).
- **Any other app** that supports the MCP standard should work too. Look in
  its docs for how to add an MCP server: a local one, or one at an address.
