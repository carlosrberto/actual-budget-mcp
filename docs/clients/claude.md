# claude.ai and the Claude apps

**Claude Desktop, with actual-budget-mcp on the same computer?** You need no
server: follow [On your
computer](../setup/on-your-computer.md#claude-desktop) instead.

A *connector* is how Claude reaches a server like this one. The web, the
desktop app and the phone apps share one list of them, kept in your Claude
account: add this server once, on the web, and it is in all of them.

Finish a guide first: on a server, [with passkeys](../setup/passkeys.md) or [with
sign-in](../setup/sign-in.md), which fit every plan, or [with access
tokens](../setup/tokens.md), for a personal plan only.

| your plan | with passkeys or sign-in | with an access token |
| --- | --- | --- |
| Free, Pro, Max, Ultra | [yes](#signing-in-with-oauth) | [yes](#with-a-token-on-a-personal-plan) |
| Team, Enterprise | [yes](#signing-in-with-oauth) | **no** |

On Free, you can have [one custom
connector](https://claude.com/docs/connectors/custom/add-unlisted.md) in total.

> [!WARNING]
> **Never use a token on a Team or Enterprise plan.** There an Owner adds the
> connector, with one key, and [every member's requests carry that same
> key](https://claude.com/docs/connectors/building/authentication.md#static-credentials-in-request-headers).
> This server can't tell those members apart. It would treat them all as the
> owner of the token, and show everyone that user's budget.

## Signing in with OAuth

You need the server's address and, usually, a client ID, which names Claude to
your sign-in provider. In the guide it is `claude`, with no secret. With a
provider of your own, [register it](#register-claude-at-your-provider) first. A
server with passkeys, or that [makes its own tokens](../auth/oauth.md), needs only
the address.

**With passkeys, do this in a browser,** not in the phone app: the window it opens
may not be able to use one. The connector then works in the app too. If the server
also has a sign-in provider, **Sign in another way** works in that window.

**On a Team or Enterprise plan:**

1. An Owner adds it in the organization's settings, under **Connectors**.
2. Each member chooses **Connect** in their own, and signs in as themselves.

**On a personal plan:**

1. On claude.ai, open
   [Connectors](https://claude.ai/customize/connectors), then **Add**,
   **Add custom connector**.
2. Enter the server's address, `/mcp` included, such as
   `https://mcp.example.com/mcp`, and choose **Continue**.
3. Choose **OAuth** (or **Sign in now**). Under **OAuth client**, if you
   registered a client, choose **Your own OAuth client** and enter its ID; if
   not, keep what Claude chose.
4. Choose **Add**, then **Connect**, and sign in **as yourself**. Claude sees
   the budget of the account you sign in with.

### Register Claude at your provider

Only with a provider of your own, and once: register a client for Claude, with
this redirect address ([Anthropic's
docs](https://claude.com/docs/connectors/building/authentication.md#callback-urls)):

```text
https://claude.ai/api/mcp/auth_callback
```

A provider that takes clients it doesn't know (Client ID Metadata Documents, or
dynamic registration) needs none of this. If it offers the scope
`offline_access`, Claude asks for it, to stay signed in.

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

## Using it

- In a chat, turn it on with **+**, then **Connectors**.
- Ask, for example, "What are my account balances in Actual?" Claude can [ask
  before it uses a
  tool](https://claude.com/docs/connectors/getting-started.md): **Allow
  once**, or **Always allow** for that tool from then on. All tools are
  read-only unless you [allow the MCP to change your budget](../writes.md).
- The connector carries a **Custom** label: Anthropic hasn't reviewed it.
- **If you also use Claude Code** with the same account, the connector
  shows up there too.

> [!WARNING]
> With `writes` enabled, keep **Allow once** for the [write
> tools](../tools.md#write-tools), above all `delete_transaction`.

**To add someone else,** see [Invite and remove users](../inviting.md).

An answer has to come within 240 seconds and fit in about 150,000 characters
([Claude's
limits](https://claude.com/docs/connectors/building/index.md#design-within-the-size-and-timeout-limits));
this server's are well under both unless many questions wait in line.

## Server requirements

Claude reaches the server [from Anthropic's servers, not from your
device](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp),
the desktop app included. So:

- it has to be on the public internet, over HTTPS on port 443, with a name that
  public DNS knows. A server that only your home network or VPN can reach
  doesn't work, even if you can open it yourself;
- the address has to be the final one: when it redirects to another name,
  [Claude drops the
  token](https://claude.com/docs/connectors/building/troubleshooting.md#your-server-url-redirects-to-a-different-host);
- a firewall has to let in [Anthropic's
  addresses](https://platform.claude.com/docs/en/api/ip-addresses);
- it may have to allow the site Claude names in its requests, if it names one:
  [the `Origin` check](#the-origin-check). Check this if the first try is
  refused.

The guides take care of this: [with passkeys](../setup/passkeys.md), [with
sign-in](../setup/sign-in.md), or [with access
tokens](../setup/tokens.md). Where Claude signs in at the provider itself, in the
[`oidc` mode](../auth/oidc.md), the provider has to be on the public internet too:
Claude's servers [ask it
directly](https://claude.com/docs/connectors/building/authentication.md), and
give it 10 seconds to answer.

## Connection problems

The server's log says why it refused a request.
[Troubleshooting](../troubleshooting.md#claudeai-and-chatgpt) says where to
look, and what each `code` means.

### The `Origin` check

If the log says `origin-not-allowed`, there are
[two ways](../troubleshooting.md#the-origin-check) to let Claude in.

Next: [where your answers go](../privacy.md#claudeai-and-the-claude-apps).
