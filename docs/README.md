# Documentation

New here? [Run it locally](setup/on-your-computer.md), in three steps.

| page | what it covers |
| --- | --- |
| [setup/on-your-computer.md](setup/on-your-computer.md) | The easiest way to start: an AI app on your computer, with no server to run. |
| [privacy.md](privacy.md) | Where your data goes, who can read your budget, and what write tools can change. |
| [setup/](setup/README.md) | Self-hosting, for ChatGPT on the web, claude.ai and the Claude apps: what you need, and which guide to follow. |
| [setup/tokens.md](setup/tokens.md) | Step by step: Claude Code on any computer, self-hosted, with access tokens (Bearer). |
| [setup/passkeys.md](setup/passkeys.md) | Step by step: ChatGPT, claude.ai and the Claude apps, self-hosted, where you sign in to the server itself with a passkey. |
| [setup/sign-in.md](setup/sign-in.md) | Step by step: the same apps, self-hosted, with a sign-in provider: OAuth and OpenID Connect (OIDC). |
| [setup/own-provider.md](setup/own-provider.md) | With sign-in: using an OpenID Connect (OIDC) provider you already have, instead of Keycloak. |
| [setup/agent.md](setup/agent.md) | A prompt for your AI agent, and the instructions it follows. |
| [clients/claude-code.md](clients/claude-code.md) | Connecting Claude Code, and checking that it works. |
| [clients/claude.md](clients/claude.md) | Connecting claude.ai and the Claude apps. |
| [clients/chatgpt.md](clients/chatgpt.md) | Connecting ChatGPT on the web, with sign-in. |
| [examples.md](examples.md) | Example questions, and what happens for each. |
| [tools.md](tools.md) | Every tool: what it returns, changes and refuses. |
| [writes.md](writes.md) | Enabling `writes` for a budget, and the risks. |
| [troubleshooting.md](troubleshooting.md) | What each error means, and what to do. |
| [inviting.md](inviting.md) | Adding someone to your server, and removing them. |
| [enrolling.md](enrolling.md) | With passkeys or sign-in: adding more budgets, managing users, backups, and every detail of the page. |
| [actual-key.md](actual-key.md) | Making an Actual API key, and finding the Sync ID. |
| [principals.md](principals.md) | The server's users, and several budgets for one user. |
| [settings.md](settings.md) | Every environment variable the server reads. |
| [auth/tokens.md](auth/tokens.md) | Making and revoking access tokens, the reverse proxy, and how it works. |
| [auth/oauth.md](auth/oauth.md) | Sign-in, as the guides set it up (`oauth`): passkeys, a provider (OpenID Connect) or both, what has to be public, and when access ends. |
| [auth/oidc.md](auth/oidc.md) | Sign-in where the provider gives AI apps their tokens (`oidc`): when to use it, what the provider must do, and how it works. |
| [install.md](install.md) | Updating it on your computer, with Homebrew or npm, and choosing a version. |
| [container.md](container.md) | Updating the container, what it needs, and running it without compose. |
| [how-it-works.md](how-it-works.md) | How a question is handled, and where secrets are kept. |

For contributors: [decisions/](decisions/README.md) (what was chosen, and why),
[building.md](building.md) (building it from source),
[tool-names.md](tool-names.md) (how a tool is named),
[committing.md](committing.md) (what is checked in a commit) and
[releasing.md](releasing.md).
