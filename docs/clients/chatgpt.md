# ChatGPT

ChatGPT signs in with OAuth or not at all, and [can't present a key of
yours](https://developers.openai.com/plugins/build/auth.md#client-identification).
So the server has to be one where people sign in: the
[`oidc`](../auth/oidc.md) mode, which [the guide](../setup/sign-in.md) sets
up. (Or [an OAuth proxy](../auth/README.md#an-oauth-proxy-in-front) signs you
in, in front of the `tokens` mode.)

> **Tried on 2026-12-23:** signed in through `oidc`, and the read tools
> answered. Tried by 2026-12-28, in voice mode: marking transactions
> cleared, and seeing where an account stands and reconciling it. Not
> checked yet: the other write tools, and a session that outlives the first
> access token. The rest comes from OpenAI's docs, read on 2026-12-22.

## Connect it

From OpenAI's [Add custom MCP
server](https://developers.openai.com/api/docs/guides/custom-mcp-server.md):

1. Open [ChatGPT Plugins](https://chatgpt.com/plugins), choose the plus
   button, then **Add custom MCP server**.
2. Give it a name, and under **Connection** enter the server's address,
   the `/mcp` path included, such as `https://mcp.example.com/mcp`.
3. Choose **OAuth**. If the provider expects a client made beforehand,
   whoever runs the server gives you its client ID, and perhaps a secret:
   they name ChatGPT to the provider, not you. Enter them here.
4. Read the risk warning, select **I understand and want to continue**,
   then **Create as a plugin**, and sign in **as yourself**: whoever signs
   in is whose budget it shows.

### In the provider

For whoever runs the server. In Keycloak, as the guide sets it up, that is
[one command](../setup/sign-in.md#add-chatgpt).

- **The redirect address** is the one ChatGPT shows as you add the server,
  `https://chatgpt.com/connector/oauth/…`; copy it exactly. [For some
  providers](https://developers.openai.com/plugins/build/auth.md#redirect-url)
  it is `https://chatgpt.com/connector_platform_oauth_redirect`.
- **It has to be on the public internet,** and say in its discovery
  document that it supports `S256`.
- **If people have to sign in again after a while,** it may not be giving
  refresh tokens: OpenAI says that [ChatGPT may lose
  access](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)
  without the `offline_access` scope. Add it to `ACTUAL_OIDC_SCOPES` if the
  provider has it.

## What ChatGPT supports

| what | in ChatGPT |
| --- | --- |
| where | [ChatGPT on the web only](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt), not the phone apps |
| who | Business: admins and owners. Enterprise and Edu: them, and members they allow. For a personal account OpenAI's pages don't say clearly: see whether **Add custom MCP server** is there |
| from where | OpenAI's servers, so a public HTTPS address (or OpenAI's own [Secure MCP Tunnel](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels.md)) |
| sign-in | [OAuth, none, or a mix](https://developers.openai.com/api/docs/guides/custom-mcp-server.md): with a client ID and secret made beforehand, a Client ID Metadata Document, or dynamic registration, with PKCE |

> [!WARNING]
> **Don't choose "No authentication".** This server refuses a request with no
> token (`401`). And if a proxy adds one person's token to requests nobody
> signed in for, anyone who finds the address reads that person's budget.

## What you see

- Install the plugin, start a new chat, type `@` and choose it.
- Each tool call can be opened, and shows all that was sent and answered.
- ChatGPT asks before a tool that writes. Each of this server's tools says
  whether it does, which [ChatGPT
  respects](https://developers.openai.com/api/docs/guides/custom-mcp-server.md);
  none does unless [writes are on](../writes.md) for you.
- After an update of this server that changes its tools, ChatGPT may need
  to read them again: in a workspace, an admin does it with **Refresh**.

## When it doesn't connect

The server's log says why it refused a request.
[Troubleshooting](../troubleshooting.md#claudeai-and-chatgpt) says where to
look, and what each `code` means. OpenAI's pages linked here say nothing of an
`Origin` header; for `origin-not-allowed`, there are [two
ways](../troubleshooting.md#the-origin-check).

Next: [where your answers go](../privacy.md#chatgpt).
