# ChatGPT

ChatGPT on the web connects only to a server where you sign in. Set that up
first, [with passkeys](../setup/passkeys.md) or [with
sign-in](../setup/sign-in.md): this page is the last step. It doesn't work in
ChatGPT's phone apps.

**Before you start the guide,** check that your ChatGPT account has **Add
custom MCP server** (step 1 below): not every plan does.

The ChatGPT **desktop** app can also use the server on your own computer, with
no sign-in: see [On your computer](../setup/on-your-computer.md#codex).

## Connect it

From OpenAI's [Add custom MCP
server](https://developers.openai.com/api/docs/guides/custom-mcp-server.md):

1. Open [ChatGPT Plugins](https://chatgpt.com/plugins), choose the plus
   button, then **Add custom MCP server**.
2. Give it a name, and under **Connection** enter the server's address,
   the `/mcp` path included, such as `https://mcp.example.com/mcp`.
3. Choose **OAuth**. It shows a redirect address: copy it, and [tell Keycloak
   about it](../setup/sign-in.md#chatgpt) or [your own
   provider](#register-chatgpt-at-your-provider). Then enter the client ID you
   made for ChatGPT (`chatgpt`, in the guide), and its secret if it has one.
   It identifies ChatGPT, not you. If the server uses passkeys, or [makes its own
   tokens](../auth/oauth.md), there is nothing to copy or enter: choose a Client
   ID Metadata Document.
4. Read the risk warning, select **I understand and want to continue**, then
   **Create as a plugin**, and sign in **as yourself**. ChatGPT sees the
   budget of the account you sign in with.

**To show this server's logo in ChatGPT,** [download
it](../../website/static/apple-touch-icon.png), then change the logo from the
plugin's **Manage** menu, in ChatGPT's settings. Only [the plugin's
owner](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)
can, and ChatGPT doesn't always offer it.

### Register ChatGPT at your provider

Register a client for ChatGPT, with PKCE, as for [any
app](../auth/oidc.md#register-each-app). With the guide's provider, that is
[one command](../setup/sign-in.md#chatgpt).

- **The redirect address** is the one ChatGPT shows as you add the server,
  `https://chatgpt.com/connector/oauth/…`; copy it exactly. [For some
  providers](https://developers.openai.com/plugins/build/auth.md#redirect-url)
  it is `https://chatgpt.com/connector_platform_oauth_redirect`.
- **It has to be on the public internet,** and say in its discovery
  document that it supports `S256`.
- **If users have to sign in again after a while,** it may not be giving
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
> token (`401`). And if a proxy adds one user's token to requests nobody
> signed in for, anyone who finds the address reads that user's budget.

## Using it

- Install the plugin, start a new chat, type `@` and choose it.
- Each tool call can be opened, and shows all that was sent and answered.
- [ChatGPT
  asks](https://developers.openai.com/api/docs/guides/custom-mcp-server.md)
  before using a write tool. There are none unless you [allow the MCP to
  change your budget](../writes.md).
- After an update of this server that changes its tools, ChatGPT may need
  to read them again: in a workspace, an admin does it with **Refresh**.

## Connection problems

The server's log says why it refused a request.
[Troubleshooting](../troubleshooting.md#claudeai-and-chatgpt) says where to
look, and what each `code` means. For `origin-not-allowed`, there are [two ways
to fix it](../troubleshooting.md#the-origin-check).

**To add someone else,** see [Invite and remove users](../inviting.md).

Next: [where your answers go](../privacy.md#chatgpt).
