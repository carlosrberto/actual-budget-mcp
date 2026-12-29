# How the server knows who is asking

Each user reaches only their own budget. So before anything else the server
has to know whose question it is. How it does that is the **auth mode**. There
are three:

| mode | who it is for | how it knows you | step by step |
| --- | --- | --- | --- |
| [`stdio`](stdio.md) | a single user, on their own machine | your app starts the server for you alone | [single user](../setup/single-user.md) |
| [`tokens`](tokens.md) | multiple users, or one on several devices | your app sends an access token, a long password that the server's admin made for you | [access tokens](../setup/tokens.md) |
| [`oidc`](oidc.md) | multiple users who sign in | you log in at a provider, which gives your app a short-lived token by itself | [sign-in](../setup/sign-in.md) |

Which ones your app can use:

| app | `stdio` | `tokens` | `oidc` |
| --- | --- | --- | --- |
| [Claude Code](../clients/claude-code.md) | yes | yes | yes |
| [Claude Desktop, Codex, Cursor, VS Code](../setup/single-user.md#6-add-it-to-your-ai-app) | yes: tried with Codex, by their docs for the others | not tried | not tried |
| [claude.ai and the Claude apps](../clients/claude.md) | no | on a personal plan, by its docs | yes |
| [ChatGPT](../clients/chatgpt.md) | no | no | yes |

"By its docs" is what hasn't been tried with this server yet.

Over stdio there is no mode to set: it is what the server does without
`ACTUAL_HTTP_PORT`. With that port set, `ACTUAL_AUTH_MODE` chooses the mode,
and `tokens` is the default. A server has one mode. To have both, run two, on
two names.

**With `oidc`, users can [enroll themselves](../enrolling.md)** on a page of
the server's, instead of you writing each one's entry and collecting their
keys. The other modes have no such page.

## An OAuth proxy in front

The other way to sign in with OAuth is a proxy that does it in front of a
server in the `tokens` mode. It is worth it when your provider can't do
what [`oidc`](oidc.md#what-the-provider-has-to-do) needs. The proxy is
yours to choose and run; none is part of this project or of its tests. It
has to:

- sign each user in, and speak the OAuth that the client expects (its
  page here says which);
- **send each user's own token** to this server, as the request's one
  `Authorization: Bearer abm_…` header, in place of the one the client
  sent. One token for everyone would make everyone the same user, and
  this server couldn't tell;
- refuse whoever it has no token for;
- pass on a `Host` that this server allows
  (`ACTUAL_HTTP_ALLOWED_HOSTS`), and drop the client's `Origin`
  ([why](../clients/claude.md#the-origin-check));
- pass the answer on as it comes, without holding it back.

It then holds everyone's token, so it needs the same care as the server.

## Whatever the mode

- **A user who isn't listed is refused.** An empty or wrong
  configuration refuses to start; it never means "everyone".
- **Each user has their own Actual API key**
  ([how to make one](../actual-key.md)). It isn't what your client
  sends to get in: it never leaves the server but to reach Actual.
- [How it works](../how-it-works.md) has what happens after you are
  recognised.
