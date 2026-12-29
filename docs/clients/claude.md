# claude.ai and the Claude apps

A *connector* is how Claude reaches a server like this one. The web, the desktop
app and the phone apps share one list of them, kept in your Claude account: add
this server once, on the web, and it is in all of them.

How you connect depends on your plan, and on how the server knows people.
Whoever runs it can say which it is.

| your plan | with the server in `oidc` | with the server in `tokens` |
| --- | --- | --- |
| Free, Pro, Max, Ultra | [you sign in](#signing-in-with-oauth) | [with a token of yours](#with-a-token-on-a-personal-plan) |
| Team, Enterprise | an Owner adds it, and [each member signs in](#signing-in-with-oauth) | **no** |

On Free, you can have [one custom
connector](https://claude.com/docs/connectors/custom/add-unlisted.md) in all.

> **What was tried,** on 2026-12-22: claude.ai signing in at a provider
> (Dex) for this server's `oidc` mode, with a client ID and secret made
> beforehand, and Claude Code using that same connector; and claude.ai
> through an OAuth proxy in front of the `tokens` mode. **Not tried yet:**
> Claude sending a token itself. Those steps come from Anthropic's docs,
> read the same day.

> [!WARNING]
> **Never use a token on a Team or Enterprise plan.** There an Owner adds the
> connector, with one key, and [every member's requests carry that same
> key](https://claude.com/docs/connectors/building/authentication.md#static-credentials-in-request-headers).
> This server would take them all for the person whose token it is, and show
> everyone that person's budget. It can't tell.

## Signing in with OAuth

You need the server's address and, from whoever runs it, usually a client ID. It
names Claude to the provider you sign in at, not you.

On a Team or Enterprise plan an Owner does this in the organization's settings,
under **Connectors**, and each member then chooses **Connect** in theirs. On a
personal plan, you do both.

1. On claude.ai, open
   [Connectors](https://claude.ai/customize/connectors), then **Add**,
   **Add custom connector**.
2. Enter the server's address, `/mcp` included, such as
   `https://mcp.example.com/mcp`, and choose **Continue**.
3. Choose **OAuth** (or **Sign in now**). Under **OAuth client**, if you
   were given a client ID, choose **Your own OAuth client** and enter it;
   if not, keep what Claude chose.
4. Choose **Add**, then **Connect**, and sign in **as yourself**: whoever
   signs in is whose budget it shows.

### In the provider

For whoever runs the server, once. Register a client for Claude, with this
redirect address ([Anthropic's
docs](https://claude.com/docs/connectors/building/authentication.md#callback-urls)):

```
https://claude.ai/api/mcp/auth_callback
```

Give people its client ID, and its secret if it has one. A provider that takes
clients it doesn't know (Client ID Metadata Documents, or dynamic
registration) needs none of this. If it offers the scope `offline_access`,
Claude asks for it, to stay signed in.

## With a token, on a personal plan

From Anthropic's [Add a connector by
URL](https://claude.com/docs/connectors/custom/add-unlisted.md#add-a-connector-by-url).
The dialog has more than one form, so a label may differ.

1. On claude.ai, open
   [Connectors](https://claude.ai/customize/connectors), then **Add**,
   **Add custom connector**.
2. Enter the server's address, `/mcp` included, such as
   `https://mcp.example.com/mcp`, and choose **Continue**.
3. Under **Sign-in method**, choose **API key**, whatever Claude
   detected. Paste your token, and under **Send as** choose
   **Authorization: Bearer**.
   (If there is no **API key**: choose **No sign-in**, and under
   **Request headers** add `authorization` with the value `Bearer `, a
   space, and your token.)
4. Choose **Add**.

To change the token later, remove the connector and add it again: its
sign-in settings can't be edited.

## What you see

- In a chat, turn it on with **+**, then **Connectors**.
- Ask, for example, "What are my account balances in Actual?" Claude can [ask
  before it uses a
  tool](https://claude.com/docs/connectors/getting-started.md): **Allow
  once**, or **Always allow** for that tool from then on. Every tool here only
  reads, unless [writes are on](../writes.md) for you: then keep **Allow
  once** for the [tools that change it](../tools.md), above all
  `delete_transaction`.
- The connector carries a **Custom** label: Anthropic hasn't reviewed it.
- **If you also use Claude Code** with the same account, the connector
  shows up there too.

An answer has to come within 240 seconds and fit in about 150,000 characters
([Claude's
limits](https://claude.com/docs/connectors/building/index.md#design-within-the-size-and-timeout-limits));
this server's are well under both unless many questions wait in line.

## What the server needs

For whoever runs it. Claude reaches the server [from Anthropic's servers, not
from your
device](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp),
the desktop app included. So:

- it has to be on the public internet, over HTTPS on port 443, with a
  name that public DNS knows. A server only your home network or VPN
  reaches doesn't work, even if you can open it yourself;
- the address has to be the final one: when it redirects to another name,
  [Claude drops the
  token](https://claude.com/docs/connectors/building/troubleshooting.md#your-server-url-redirects-to-a-different-host);
- a firewall has to let in
  [Anthropic's addresses](https://platform.claude.com/docs/en/api/ip-addresses);
- it may have to allow the site Claude names in its requests, if it names
  one: [the `Origin` check](#the-origin-check). See to it if the first try
  is refused.

The guides set it up so: [signing in](../setup/sign-in.md), or [a token
each](../setup/tokens.md). For `oidc`, the provider has to be on the public
internet too: Claude's servers [ask it
directly](https://claude.com/docs/connectors/building/authentication.md), and
give it 10 seconds to answer.

## When it doesn't connect

The server's log says why it refused a request.
[Troubleshooting](../troubleshooting.md#claudeai-and-chatgpt) says where to
look, and what each `code` means.

### The `Origin` check

If the log says `origin-not-allowed`, there are
[two ways](../troubleshooting.md#the-origin-check) to let Claude in.

Next: [where your answers go](../privacy.md#claudeai-and-the-claude-apps).
