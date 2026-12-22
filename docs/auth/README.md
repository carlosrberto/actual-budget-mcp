# How the server knows who is asking

Each person reaches only their own budget, so before anything else the
server has to know whose question it is. How it does that is the **auth
mode**.

| mode | who it is for | how it knows you | set it up |
| --- | --- | --- | --- |
| `stdio` | one person, on their own machine | your client starts the server for you alone | [stdio.md](stdio.md) |
| `tokens` | several people, or one person on several devices | your client sends a token made for you | [tokens.md](tokens.md) |
| `oidc` | several people who sign in | your client sends a token from an OAuth provider you signed in at | [oidc.md](oidc.md) |

Which one your client can use:

| client | `stdio` | `tokens` | `oidc` |
| --- | --- | --- | --- |
| [Claude Code](../clients/claude-code.md) | yes | yes | yes, by its docs |
| [claude.ai and the Claude apps](../clients/claude.md) | no | on a personal plan, by its docs | yes, by its docs |
| [ChatGPT](../clients/chatgpt.md) | no | no | yes, by its docs |

"By its docs" is what hasn't been tried with this server yet.

`stdio` needs no `ACTUAL_AUTH_MODE`: it is what the server does without
`ACTUAL_HTTP_PORT`. With that port set, `ACTUAL_AUTH_MODE` chooses the
mode, and `tokens` is the default. A server has one mode: to have both,
run two, on two names.

**With `oidc`, people can [enroll themselves](../enrolling.md)** on a page of
the server's, instead of you writing each one's entry and collecting their
keys. The other modes have no such page.

## An OAuth proxy in front

The other way to sign in with OAuth is a proxy that does it in front of a
server in the `tokens` mode. It is worth it when your provider can't do
what [`oidc`](oidc.md#what-the-provider-has-to-do) needs. The proxy is
yours to choose and run; none is part of this project or of its tests.
claude.ai has been used through one; ChatGPT hasn't. It has to:

- sign each person in, and speak the OAuth that the client expects (its
  page here says which);
- **send each person's own token** to this server, as the request's one
  `Authorization: Bearer abm_…` header, in place of the one the client
  sent. One token for everyone would make everyone the same person, and
  this server couldn't tell;
- refuse whoever it has no token for;
- pass on a `Host` that this server allows
  (`ACTUAL_HTTP_ALLOWED_HOSTS`), and drop the client's `Origin`
  ([why](../clients/claude.md#the-origin-check));
- pass the answer on as it comes, without holding it back.

It then holds everyone's token, so it needs the same care as the server.

## Whatever the mode

- **Someone who isn't listed is refused.** An empty or wrong
  configuration refuses to start; it never means "everyone".
- **Each person has their own Actual API key**
  ([how to make one](../actual-key.md)). It isn't what your client
  sends to get in: it never leaves the server but to reach Actual.
- [How it works](../how-it-works.md) has what happens after you are
  recognised.
