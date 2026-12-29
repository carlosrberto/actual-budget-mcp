# Which setup is for me?

A *user* here is someone who asks an AI app about their budget. The *admin* is
who runs the server. For a single user, they are the same.

| the setup | for | what it takes |
| --- | --- | --- |
| [**Single user:** an AI app on your computer](single-user.md) | you alone, with an app that can run a local MCP server: Claude Code, Claude Desktop, Codex, Cursor, VS Code and others | Node on that computer |
| [**Multiple users with access tokens**](tokens.md) | a few users, or you on several computers, with Claude Code | a machine that is always on, Docker, and a name with HTTPS |
| [**Multiple users with sign-in**](sign-in.md) | ChatGPT, claude.ai and the Claude apps on a phone, or users who should log in | the same, a second name, and a provider where users have accounts, which the guide sets up too |

**How the two for multiple users differ:**

- **An access token** is a long random password that the admin creates for
  each user, or for each of their devices. The AI app sends it with every
  question, so the server knows whose budget to open.
- **With sign-in,** users log in at a provider, a service that has their
  accounts, in their browser. Nobody hands out tokens.

Both also fit a single user who wants their budget on a phone or on several
computers.

A few more cases:

- **claude.ai and the Claude apps on a personal plan** can send [an access
  token too](../clients/claude.md#with-a-token-on-a-personal-plan), by
  Anthropic's docs.
- **Someone else runs the server, and gave you an address?** You only have to
  connect: [Claude Code](../clients/claude-code.md#over-http-with-a-token),
  [claude.ai and the Claude apps](../clients/claude.md) or
  [ChatGPT](../clients/chatgpt.md). If the address ends in `/enroll`, [start
  there](../enroll-yourself.md).
- **Have an AI agent do it?** [Give it this page](agent.md): it says what to
  paste, and what you do yourself.

Not sure? Start with the single-user setup. The files you make there are the
ones the other setups use.

Whichever you choose, you need an Actual server of version 26.12 or later. Each
user's budget is opened with their own key, and the server only reads until its
admin [lets it change a budget](../writes.md).
