# Which setup is for me?

Find yourself in the left column.

| who will use it | the setup | what it takes |
| --- | --- | --- |
| **Just me,** with Claude Code on my computer | [For yourself](just-me.md) | Node on that computer |
| **A few people, or me on several devices,** with Claude Code | [A token each](tokens.md) | a machine that is always on, Docker, and a name with HTTPS |
| **People who sign in,** or anyone who wants ChatGPT, or Claude on a Team or Enterprise plan | [Signing in](sign-in.md) | the same, two names, and a provider where people have accounts, which the guide sets up too |

Two more cases:

- **claude.ai or the Claude apps, on a personal plan,** work with signing in. A
  token should work too, by Anthropic's docs, but hasn't been tried.
- **Someone else runs the server, and gave you an address?** You only have to
  connect: [Claude Code](../clients/claude-code.md#over-http-with-a-token),
  [claude.ai and the Claude apps](../clients/claude.md) or
  [ChatGPT](../clients/chatgpt.md). If the address ends in `/enroll`,
  [start there](../enroll-yourself.md).

**Have an AI agent do it?** [Give it this page](agent.md): it says what to
paste, and what you do yourself.

Not sure? Start with yourself. The files you make there are the ones the other
setups use.

Whichever you choose, you need an Actual server of version 26.12 or later. Each
person's budget is opened with their own key, and the server only reads until
you [let it change a budget](../writes.md).
