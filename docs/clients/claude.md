# claude.ai and the Claude apps

The web, the desktop app and the phone apps share one list of
**connectors**, kept in your Claude account: add this server once, on the
web, and it is in all of them.

> **What was tried:** on 2026-12-22, claude.ai was connected through an
> OAuth proxy in front of this server, in the `tokens` mode, and got its
> answer. **Not tried yet:** Claude sending a token itself, as below. Those
> steps come from Anthropic's docs, read the same day.

| your plan | can you connect? |
| --- | --- |
| Free, Pro, Max, Ultra | yes, with a [token](../auth/tokens.md) of yours, by Anthropic's docs. On Free, [one custom connector](https://claude.com/docs/connectors/custom/add-unlisted.md) in all |
| Team, Enterprise | **not with a token**: only behind an OAuth proxy |

**Why not on a Team or Enterprise plan:** there an Owner adds the
connector, with one key, and
[every member's requests carry that same key](https://claude.com/docs/connectors/building/authentication.md#static-credentials-in-request-headers).
This server would take them all for the person whose token it is, and show
everyone that person's budget. It can't tell. Don't do it.

**OAuth login (`oidc`) isn't built yet;** it is planned:
[#8](https://github.com/carlosrberto/actual-budget-mcp/issues/8). Until
then, signing in with OAuth needs a proxy in front:
[what it has to do](../auth/README.md#signing-in-with-oauth).

## What the server needs

Claude reaches it
[from Anthropic's servers, not from your device](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp),
the desktop app included. So:

- it has to be on the public internet, over HTTPS on port 443, with a
  name that public DNS knows. A server only your home network or VPN
  reaches doesn't work, even if you can open it yourself;
- the address has to be the final one: when it redirects to another
  name, [Claude drops the token](https://claude.com/docs/connectors/building/troubleshooting.md#your-server-url-redirects-to-a-different-host);
- a firewall has to let in
  [Anthropic's addresses](https://platform.claude.com/docs/en/api/ip-addresses);
- it may have to allow the site Claude names in its requests, if it names
  one: [the `Origin` check](#the-origin-check). See to it if the first try
  is refused.

Set it up as in [`tokens`](../auth/tokens.md), with a reverse proxy.

## Connect it, on a personal plan

From Anthropic's
[Add a connector by URL](https://claude.com/docs/connectors/custom/add-unlisted.md#add-a-connector-by-url).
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
- Ask, for example, "What are my account balances in Actual?" Claude can
  [ask before it uses a tool](https://claude.com/docs/connectors/getting-started.md):
  **Allow once**, or **Always allow** for that tool from then on. Every
  tool here only reads.
- The connector carries a **Custom** label: Anthropic hasn't reviewed it.
- **If you also use Claude Code** with the same account, the connector
  shows up there too.

An answer has to come within 240 seconds and fit in about 150,000
characters
([Claude's limits](https://claude.com/docs/connectors/building/index.md#design-within-the-size-and-timeout-limits));
this server's are well under both unless many questions wait in line.

## When it doesn't connect

The server's log has a line for each request it refused:
`"event":"request"` and a `code`. The log is what the server writes on
its stderr: the terminal it runs in, or `docker compose logs`.

| the log says | what to do |
| --- | --- |
| nothing at all | the request didn't arrive: check the DNS name, port 443, the certificate and the firewall |
| `host-not-allowed` | add the server's own name to `ACTUAL_HTTP_ALLOWED_HOSTS`, and have the reverse proxy pass `Host` on |
| `origin-not-allowed` | the request named a website this server doesn't know as its `Origin`, perhaps Claude's own: [the `Origin` check](#the-origin-check) |
| `no-token` | the connector was added without it: remove it, and choose **API key** this time |
| `malformed-token` | what arrived isn't one of this server's tokens: often `Bearer` typed twice, or not at all |
| `unknown-token` | mistyped or revoked: make another |
| `unknown-principal` | the token is for someone added to the principals file since the server started: restart it |
| `tokens-file-unusable` | the server can't read its tokens file, or the file is malformed: `token list` says which |

### The `Origin` check

A request can name the website it comes from, in an `Origin` header. This
server refuses one that names a site it doesn't know, and takes one that
names none. Anthropic lists, among the causes of a failed connection,
[an overly strict `Origin` check that rejects its requests](https://claude.com/docs/connectors/building/testing.md);
it doesn't say which `Origin` Claude sends, or when.

If the log says `origin-not-allowed`, there are two ways:

- **Have the reverse proxy drop the `Origin` header.** Nothing else
  changes in this server.
- **Add the site's name** to `ACTUAL_HTTP_ALLOWED_HOSTS`, as in
  `mcp.example.com,claude.ai`. `claude.ai` is a guess. This allows more
  than Claude: any request that says it comes from that name, over `http`
  or `https` and on any port, and any request that gives that name as its
  `Host`. A token is still needed for all of them.

A setting for origins alone may come with
[#8](https://github.com/carlosrberto/actual-budget-mcp/issues/8).

Anthropic's own list is
[Troubleshoot your connector](https://claude.com/docs/connectors/building/troubleshooting.md).

Next: [where your answers go](../privacy.md#claudeai-and-the-claude-apps).
