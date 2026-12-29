# Documentation

New here? [Find the setup for you](setup/README.md), and follow its guide. Something
went wrong? See [Troubleshooting](troubleshooting.md).

| page | what it answers |
| --- | --- |
| [setup/](setup/README.md) | Which of the setups is for you. |
| [setup/just-me.md](setup/just-me.md) | Step by step: you alone, with Claude Code on your computer. |
| [setup/tokens.md](setup/tokens.md) | Step by step: a few people with a token each, in a container behind HTTPS. |
| [setup/sign-in.md](setup/sign-in.md) | Step by step: people who sign in, with Keycloak, in a container behind HTTPS. |
| [setup/agent.md](setup/agent.md) | Have an AI agent set it up: what to paste, and what the agent has to ask, do and check. |
| [tools.md](tools.md) | What you can ask, and what each tool answers or changes. |
| [install.md](install.md) | Running the server from npm, or building it from its source, and updating it. |
| [container.md](container.md) | Running the published image, with or without compose. |
| [settings.md](settings.md) | Every environment variable the server reads. |
| [principals.md](principals.md) | The file that lists several people, and how the server runs for each. |
| [writes.md](writes.md) | Letting a person change their budget, and what is refused even then. |
| [auth/](auth/README.md) | How does the server know who is asking, and which mode is for me? |
| [auth/stdio.md](auth/stdio.md) | One person, on their own machine. |
| [auth/tokens.md](auth/tokens.md) | Several people on one server, each with a token. |
| [auth/oidc.md](auth/oidc.md) | Several people on one server, each signing in at an OAuth provider. |
| [enrolling.md](enrolling.md) | With `oidc`: a page where people give their own key: how to set it up, back it up and stop someone. |
| [enroll-yourself.md](enroll-yourself.md) | You were sent a page to enroll on: how to use it. |
| [actual-key.md](actual-key.md) | Making an Actual API key, and finding the Sync ID. |
| [clients/claude-code.md](clients/claude-code.md) | Connecting Claude Code, in each of the three ways. |
| [clients/claude.md](clients/claude.md) | Connecting claude.ai and the Claude apps. |
| [clients/chatgpt.md](clients/chatgpt.md) | Connecting ChatGPT, which needs people to sign in. |
| [troubleshooting.md](troubleshooting.md) | What each error means, and what to do. |
| [privacy.md](privacy.md) | Where your answers go, who can read your budget, and what a write changes. |
| [how-it-works.md](how-it-works.md) | What a question goes through, and who holds which secret. |

For whoever works on the server: [decisions/](decisions/README.md) (what
was chosen, and why), [plans/](plans/README.md) (what isn't built yet),
[tool-names.md](tool-names.md) (how a tool is named),
[committing.md](committing.md) (what is checked in a commit) and
[releasing.md](releasing.md).
