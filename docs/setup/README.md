# When to self-host

**Most people don't need to.** For an AI app on your computer, follow [Running
it locally](on-your-computer.md), on each one you use.

ChatGPT on the web, claude.ai and the Claude apps on your phone can't start a
program on your computer. For those, you self-host actual-budget-mcp: you run it
on a server that they reach over the internet.

## What you need

- an always-on Linux machine with Docker, and about 1 GB of free memory;
- a domain name you own;
- ports 80 and 443 open to the internet;
- an Actual server, version 26.12 or later.

## How users sign in

A server uses one of two methods, and your AI app decides which:

| method | technical name | works with |
| --- | --- | --- |
| [Sign-in](sign-in.md) | OAuth 2.1, with an OpenID Connect (OIDC) provider | ChatGPT, claude.ai, the Claude apps, Claude Code |
| [Access tokens](tokens.md) | Bearer tokens that you create | Claude Code, and claude.ai and the Claude apps on a personal plan |

## Set it up

**Follow [On a server, with sign-in](sign-in.md).** It works with all of these
apps. You sign in with your browser, with an account at a *sign-in provider*,
and the guide sets one up too. If you already have one, [use
yours](own-provider.md): any OpenID Connect provider that [meets the
requirements](../auth/oidc.md#provider-requirements) works.

Then you can [invite others](../inviting.md). Users reach only their own
budgets. The server holds their Actual keys, so [tell them](../privacy.md) that
you could read and change those budgets.

## With access tokens, for Claude Code

If you only use Claude Code, you don't need a sign-in provider: see [On a
server, with access tokens](tokens.md). You create a long random password on
the server, and the app sends it with every question.

claude.ai and the Claude apps can use [an access token
too](../clients/claude.md#with-a-token-on-a-personal-plan), on a personal plan.
ChatGPT can't.
