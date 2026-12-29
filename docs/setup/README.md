# Choose your setup

Where is the AI app you want to use?

| your AI app is | set it up | what you need |
| --- | --- | --- |
| **on your computer:** Claude Code, Claude Desktop, Codex, the ChatGPT desktop app, Cursor, VS Code | [On your computer](on-your-computer.md) | Node 26 |
| **Claude Code, on several computers** | [On a server, with access tokens](tokens.md) | an always-on Linux machine with Docker; a domain name you own; ports 80 and 443 open to the internet |
| **on the web or your phone:** ChatGPT on the web, claude.ai, the Claude apps | [On a server, with sign-in](sign-in.md) | the same, plus about 1 GB of memory for a sign-in provider (the guide sets one up, or you [use your own](own-provider.md)) |

For all of them you need an Actual server of version 26.12 or later.

**Not sure?** Start on your computer. It is the shortest setup, and you can
move to a server later.

**You don't need a server for two computers,** or for two people with a laptop
each. Follow [On your computer](on-your-computer.md) on each one.

**Would you rather have an AI agent do it?** [Give it this](agent.md).

## Access tokens or sign-in?

- **An access token** is a long random password you create on the server. The
  AI app sends it with every question, so the server knows whose budget to
  open.
- **With sign-in,** you log in with your browser, using an account at a
  *sign-in provider*. There is no token to copy.

claude.ai and the Claude apps can use [an access token
too](../clients/claude.md#with-a-token-on-a-personal-plan), on a personal plan.

**You can [invite others](../inviting.md) later.** Set the server up for
yourself first. Users reach only their own budgets. The server holds their
Actual keys, so you could read and change those budgets: [tell
them](../privacy.md).

## Good to know

- **It is read-only** until you [allow it to change your
  budget](../writes.md).
- **Other apps with MCP support** should work too. Look in the app's docs for
  how to add a local or a remote MCP server.
