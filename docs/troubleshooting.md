# Troubleshooting

Find your problem in this table:

| where you are | what you see | go to |
| --- | --- | --- |
| any app, on your own computer | it can't start the server, or says it closed | [An app on your own computer](#an-app-on-your-own-computer) |
| Claude Code, on your own computer | `✘ Failed to connect`, `Connection closed` | [Claude Code, on your computer](#claude-code-on-your-computer) |
| Claude Code, with a server's address | `HTTP 401`, `HTTP 403`, `Unable to connect` | [Claude Code, with a server](#claude-code-with-a-server) |
| claude.ai, the Claude apps, ChatGPT | the connection fails | [claude.ai and ChatGPT](#claudeai-and-chatgpt) |
| a chat, after connecting | a question fails | [When a budget doesn't open](#when-a-budget-doesnt-open) |
| the server's log | a line with a `code` | [Requests it refused](#requests-the-server-refused), or [budgets that don't open](#when-a-budget-doesnt-open) |
| the enrollment page | it refuses you | [its own table](enrolling.md#error-codes) |

## Find the log

Most answers are in the server's log. It names users by id, and never contains
keys, tokens or budget data.

- **In a container:** `docker compose logs actual-budget-mcp`, in the folder of
  your `compose.yaml`.
- **Started by hand:** in the terminal it runs in. (It writes to stderr.)
- **Started by your AI app:** in [the app's own
  logs](#an-app-on-your-own-computer).

Each line is JSON. `message` describes the problem, often with the setting to
check. Look up its `code` on this page.

## When a budget doesn't open

The server recognized the user, but couldn't open their budget. On your
computer, the server stops at startup. On a server, only that user's questions
fail.

| `code` | what it means | what to do |
| --- | --- | --- |
| `budget-not-found` | the key can't reach a budget with that Sync ID | copy the **Sync ID**, not the Budget ID above it; make the key with this budget open |
| `auth-failed` | Actual refused the key: mistyped, revoked, made on another server, deleted when the server's password changed, or the server is older than 26.12 | [make a new key](actual-key.md), and put it where the old one was: in its file or, with passkeys or sign-in, [on the page](enrolling.md#rename-replace-the-key-or-remove) |
| `invalid-connection` | the key's file doesn't contain a valid Actual API key: a character is missing, or it is a password | save the key's file again: `actual_` and 43 more characters |
| `encryption-failed` | the budget is encrypted, and its encryption password is missing or wrong | give the right one: `encryptionPasswordFile` in the principals file, or `ACTUAL_ENCRYPTION_PASSWORD`. With passkeys or sign-in, give the budget its key again on the page, which asks for the password |
| `network-failure` | nothing answered at that address | open it from the machine the server runs on. In a container, `localhost` is the container itself. Look for a typo, a VPN, or a certificate that Node doesn't trust (for a private certificate authority, set `NODE_EXTRA_CA_CERTS` to its certificate file) |
| `timeout` | the budget took too long | as `network-failure`. For a large budget on a slow link, raise `ACTUAL_READ_TIMEOUT_SECONDS` or, at a start on your computer, [`ACTUAL_START_TIMEOUT_SECONDS`](#claude-code-gives-up-waiting) |
| `rate-limited` | Actual refuses requests from this address for now. It allows 500 a minute, and each start or question takes a few | wait, then try again. The message says how long when the Actual server does. The address and the key are fine |
| `credential-unreadable` | a key's or password's file can't be read, or is empty | the message names the field; check the file, and that the account the server runs as can read it |
| `busy` | too many questions of this user were waiting. One is read at a time | ask again once the earlier answers have come |
| `actual-error` | Actual's library failed without saying why | check that the Actual server is 26.12 (**Settings**, **General**, **About**) |
| `worker-failed` | the process reading the budget stopped unexpectedly | try again; if it keeps happening, it is a bug in this server |

## An app on your own computer

Your app says the server failed, disconnected or closed. The server stopped at
startup, and its log says why. The quickest way to see the reason is to [start
the server by hand](setup/on-your-computer.md#test-it-by-hand).

If the line has a `code`, look it up [above](#when-a-budget-doesnt-open). If it
has none, a setting is wrong:

| the message says | what it means | what to do |
| --- | --- | --- |
| "… is not set" | a required setting is missing or empty | add the server again, with every value filled in |
| "… is wrong" | a value has the wrong shape: an address without `https://`, something that isn't an API key, a Sync ID with spaces, a timeout that isn't a whole number of seconds | the message names the setting; copy the value again |
| "`ACTUAL_PRINCIPALS_FILE` is wrong" | the file can't be read, an entry in it is wrong, or a key's file isn't there | the message names the entry and the field |
| "… are both set" | there is a principals file, and the settings of one user too. One of them often comes from the terminal the app was started in | keep one form; `unset` the other in that terminal |
| "… is set but empty or blank" | `ACTUAL_ENCRYPTION_PASSWORD` is there with nothing in it | leave it out if the budget isn't encrypted. With the command that asks, press Enter at the encryption password |

After a change to the principals file, restart the app. After a change to a
setting, correct it in the app's configuration too.

If it starts by hand but not from the app, the app has a different
configuration or can't find Node: compare its configuration with [the
guide](setup/on-your-computer.md#your-ai-app). Each app keeps the
server's log somewhere:

| app | the log |
| --- | --- |
| Claude Code | [its own command](#read-the-log-in-claude-code) |
| Claude Desktop | `mcp-server-actual-budget-mcp.log`, in `~/Library/Logs/Claude` on macOS and `~/.config/Claude/logs` on Linux ([its docs](https://modelcontextprotocol.io/docs/develop/connect-local-servers)) |
| Cursor | the **Output** panel, under **MCP Logs** ([its docs](https://cursor.com/docs/mcp)) |
| VS Code | **MCP: List Servers**, the server, **Show Output** ([its docs](https://code.visualstudio.com/docs/agents/run/manage-mcp-servers)) |

## Claude Code, on your computer

`claude mcp get actual-budget-mcp` says `✘ Failed to connect` and `Connection
closed` when the server stopped as it started. See [the reasons
above](#an-app-on-your-own-computer) first.

After changing a setting, add the server to Claude Code again. A principals
file needs no new `claude mcp add`: restart Claude Code, or reconnect in
`/mcp`.

### Read the log in Claude Code

Claude Code keeps the log per folder you ran it from. On macOS, run
`claude mcp get actual-budget-mcp` and, right after it, this, which needs
`jq`. It shows the latest attempt from any folder:

```sh
command ls -t ~/Library/Caches/claude-cli-nodejs/*/mcp-logs-actual-budget-mcp/*.jsonl \
  | head -1 \
  | xargs jq -r '(.error // .debug // empty) | select(contains("\"event\":"))'
```

On Linux the same folder is under `~/.cache/claude-cli-nodejs/`.

The reason is usually there twice. When the server stops at start, Claude Code
starts it once more, and keeps the first run under `debug` ("stderr of the
stdio server before restarting it") and the second under `error` ("Server
stderr"). Its docs don't describe this. They say that its [retries of a first
connection](https://code.claude.com/docs/en/mcp#failed-first-connections)
don't apply to a server that it starts itself.

Other lines you may see:

- `"event":"worker"`: the process reading the budget started or stopped. With
  `worker-output`, Actual's library wrote warnings: there is one such line per
  process, at its end. It says how many, and never what they said, as they may
  name a path.
- `"event":"crash"` ("An unexpected error stopped the server"): the server
  failed in a way it doesn't explain, so that no detail of your budget or
  server reaches the log. Start it again (in Claude Code, `/mcp`, then
  reconnect). If it keeps happening, it is a bug in this server.

### `Connection closed`, and nothing from the server

The server didn't start at all.

- **Is the path still there?** `claude mcp get actual-budget-mcp` shows it. With
  npm, it goes away when you update or remove that Node: add the server again.
  For a
  [build of your own](building.md), check that `dist/index.js` is there.
- **"needs Homebrew's node@26, which is gone":** an upgrade of Homebrew's
  `node` to a newer version took Node 26 away. Get it back, then restart your
  app: `brew reinstall actual-budget-mcp`.
- **What did npm or Node say?** That is plain text, which the command above
  leaves out. Run it without its `select(…)` to see it. An unsupported Node is
  refused there.
- **`command not found` from `npx`:** Claude Code runs in a clone of this
  repository, where npm takes the name for the folder's own project. Use a
  [build of your own](building.md#use-your-build-in-an-ai-app) there.

### Claude Code gives up waiting

`connection timed out after 30000ms` has two usual causes:

- **The first download, with npm.** Run this once in a terminal, which only downloads
  the server, and try again: `npx -y -p @carlosrberto/actual-budget-mcp@latest
  true`.
- **A start timeout above 12 seconds,** with a budget slow to open. Claude Code
  waits 30 seconds in all, and starts the server twice. If you raised
  `ACTUAL_START_TIMEOUT_SECONDS`, start Claude Code with an `MCP_TIMEOUT` (in
  milliseconds) above twice it, plus a few seconds. For 30 seconds:
  `MCP_TIMEOUT=70000 claude`.

With the default start timeout the server stops first and says why, so you see
`Connection closed` instead.

## Claude Code, with a server

`claude mcp get actual-budget-mcp` says why. For a `401` or a `403` it always
suggests checking the token. The server's own words come after, at `Error
detail`.

| it says | what to do |
| --- | --- |
| `HTTP 401` | With a token: it is mistyped or revoked; [make another](auth/tokens.md#make-list-and-revoke-tokens). If you sign in: do it again, `claude mcp login actual-budget-mcp`. If it keeps happening, the server's log has [the reason](#requests-the-server-refused) |
| `HTTP 403`, "This Host is not allowed" | add the name in the address to `ACTUAL_HTTP_ALLOWED_HOSTS`, and check that the reverse proxy passes `Host` on |
| `HTTP 403`, "This server doesn't serve you" | With a token: its user was added to the principals file after the server started, which needs a restart. If you sign in: that account has no budget on this server yet. Add one at `/enroll`, or sign in with the other account |
| `HTTP 503`, "can't check tokens now" | With a token: the server can't read its tokens file, or the file is malformed; `token list` on the server says which. If you sign in: it can't reach the provider or, with [its own tokens](#with-oauth), read its database. Your token may be fine |
| `Unable to connect` | the server isn't running there, or a proxy or firewall is in the way |
| `ENOTFOUND` | the name in the address doesn't exist: look for a typo |
| "MCP endpoint not found" | the address must end in `/mcp`, with nothing after it |
| "The TLS handshake failed" | the address says `https://`, and what answers there speaks plain HTTP: check the reverse proxy |

## claude.ai and ChatGPT

These apps connect from their own servers, never from your device. First check
in [the server's log](#find-the-log) whether the request arrived:

- **Nothing in the log:** it didn't arrive. Check the DNS name, port 443, the
  certificate and the firewall. An address that only your home network or VPN
  reaches doesn't work.
- **A line with a `code`:** look it up in the next table.
- **One `no-token` and nothing after it,** when you sign in: that line is how
  each sign-in starts, and the app got no further. It couldn't read the
  server's metadata: does the proxy pass [every public
  path](auth/oauth.md#which-addresses-have-to-be-public)? In the [`oidc`
  mode](auth/oidc.md), it may also be that it couldn't read the provider's
  discovery document, or isn't registered there.

Anthropic has a list of its own, [Troubleshoot your
connector](https://claude.com/docs/connectors/building/troubleshooting.md).

## Requests the server refused

The log has a line for each refused request, with `"event":"request"` and a
`code`.

### In any mode

| status | `code` | what to do |
| --- | --- | --- |
| 403 | `host-not-allowed` | add the server's own name to `ACTUAL_HTTP_ALLOWED_HOSTS`, and have the reverse proxy pass `Host` on |
| 403 | `origin-not-allowed` | the request named a website that this server doesn't know: [the `Origin` check](#the-origin-check) |
| 405 | `method-not-allowed` | normal when somebody opens the address in a browser: `/mcp` is for AI apps, which `POST` to it |
| 413 | `body-too-large` | the request was over 256 KiB. Ask for less at once, such as part of a statement |

### With `tokens`

| status | `code` | what to do |
| --- | --- | --- |
| 401 | `no-token` | the app was added without the token. In claude.ai, remove the connector, and choose **API key** this time |
| 401 | `malformed-token` | what arrived isn't one of this server's tokens: often `Bearer` typed twice, or not at all |
| 401 | `unknown-token` | mistyped or revoked: make another |
| 403 | `unknown-principal` | the token is for a user added to the principals file since the server started: restart it |
| 503 | `tokens-file-unusable` | the server can't read its tokens file, or the file is malformed: `token list` says which. It is often the `token` command run as another account, such as root |

### With `oidc`

| status | `code` | what it means |
| --- | --- | --- |
| 401 | `no-token` | the app hasn't signed in yet. One of these starts every sign-in. If nothing follows, the app couldn't read the metadata or the provider's discovery, or isn't registered there |
| 401 | `wrong-audience` | the token isn't for this server. Compare its `aud` with `ACTUAL_OIDC_AUDIENCE` or, without that setting, with the server's address: see [the audience](auth/oidc.md#the-audience) |
| 401 | `wrong-issuer` | `ACTUAL_OIDC_ISSUER` isn't what the provider writes in `iss`, or the token is from another one |
| 401 | `malformed-token` | not a JWT, or one without `exp`: an opaque token, or one of the `tokens` mode |
| 401 | `expired-token` | normal: the app gets another. If it always says so, a clock is wrong |
| 401 | `token-not-valid-yet` | the provider's clock is over 30 seconds ahead of this one's |
| 401 | `algorithm-not-allowed` | signed with a shared secret (`HS256`) or not at all: choose RS256 or ES256 in the provider |
| 401 | `wrong-token-type` | a JWT of another kind, by its own header |
| 401 | `id-token` | the app sent its ID token instead of the access token |
| 401 | `unknown-key`, `bad-signature` | not signed with a key the provider publishes |
| 403 | `unknown-identity` | a good token of a user this server doesn't know. They haven't added a budget at `/enroll`, or signed in with another account, or the provider gives the page [another `sub`](enrolling.md#1-make-a-client-for-the-page) for them. If you list users in the principals file, check `oidcIdentity`, and restart after changing it |
| 403 | `person-disabled` | they enrolled, and an admin stopped them |
| 403 | `server-changed` | they enrolled when the server used another Actual: they must paste a key again |
| 403 | `claim-missing` | the token has no such claim, or it isn't text: check `ACTUAL_OIDC_CLAIM`, and whether the provider needs a scope to give it (`ACTUAL_OIDC_SCOPES`) |
| 403 | `email-not-verified` | the claim is `email`, and the token doesn't say it is verified |
| 403 | `ambiguous-identity` | the claim's list matches two users, or one user is in the principals file and has enrolled too |
| 503 | `provider-unreachable` | the provider didn't answer this server, or not with a `200` within a few seconds |
| 503 | `provider-misconfigured` | its discovery document names another issuer, has no key set over HTTPS, or is over 1 MiB: compare `ACTUAL_OIDC_ISSUER` with the document's `issuer` |
| 503 | `key-not-known-yet` | the token names a key this server doesn't have and hasn't looked for yet: normal for up to 30 seconds after the provider changes its keys. If the provider has no such key, it becomes a 401 `unknown-key` at the next look |
| at start | `in-file-and-database` | a warning: a user is in the principals file and has enrolled too, and is refused. [Take them off one of the two](enrolling.md#moving-a-user-from-the-principals-file) |
| 503 | `enrollment-unreadable` | the database of those who enrolled can't be read, and the file doesn't have this user: check its folder, and the disk |

### With `oauth`

For [this server's own tokens](auth/oauth.md). At `/mcp`, the lines have
`"event":"request"`:

| status | `code` | what it means |
| --- | --- | --- |
| 401 | `no-token` | the app isn't connected yet. One of these starts every connection. If nothing follows, the app couldn't read the metadata: does the proxy pass [every public path](auth/oauth.md#which-addresses-have-to-be-public)? |
| 401 | `expired-token` | normal: the app renews it. If it always says so, a clock is wrong |
| 401 | `connection-ended` | the app was disconnected, or its user was stopped or removed: they connect it again |
| 401 | `bad-signature` | signed with another key: normal once for each app after you [change the signing key](auth/oauth.md#the-signing-key) |
| 401 | `wrong-issuer`, `wrong-audience` | a token made for another address: `ACTUAL_PUBLIC_URL` was changed. Users connect their apps again |
| 401 | `malformed-token`, `algorithm-not-allowed`, `wrong-token-type` | not a token of this server: often one of the provider's, from before you turned this mode on. Remove the server from the app, and add it again |
| 403 | `server-changed`, `ambiguous-identity` | as [in `oidc`](#with-oidc) |
| at start | `passkeys-of-another-address` | a warning: some passkeys were made for another name than `ACTUAL_PUBLIC_URL` has now, and don't work: [changing the address](setup/passkeys.md#changing-the-servers-address) |
| at start | `account-seal-broken` | a warning: an account, a passkey, a code or a link was changed outside the server, or damaged, and is not used. Reset that user's sign-in, or invite them again. If you changed the sealing key, keep the old key's line in the file |
| at start | `not-allowed-turned-off` | a warning, after changing to passkeys alone: some users weren't let in by the provider's rule when they last signed in there, so they were disabled, once. To let one back in, [enable them in **Users**](enrolling.md#with-passkeys). If it says that no admin is left, [make one with the command](setup/passkeys.md#6-create-your-passkey) first |
| at start | `enrolled-and-linked` | a warning: some users have budgets or apps from when there was only the provider, and their account there is linked to another user's account here. Nothing is joined. Have each sign in, add a passkey, and unlink that account in **How you sign in**. Then restart the server: it gives the first ones an account of their own, and they sign in at the provider |
| at start | `accounts-without-a-passkey` | a warning, after changing to passkeys alone: some users signed in only at the provider, and can't any more. None has a budget or a connected app. Invite those who should come back |
| at start | `passkeys-off` | a warning, after changing to a provider alone: some users with budgets were invited to sign in with a passkey, and can't. Nothing of theirs is deleted: [have both](auth/oauth.md#have-both) again |
| at start | `links-of-another-provider` | a warning: some accounts are linked to another `ACTUAL_OIDC_ISSUER` or by another `ACTUAL_OIDC_CLAIM`. If that was a mistake, put it right. If you moved to another provider, users sign in with their passkey and [link their account again](enrolling.md#link-your-account-at-the-provider). [Reset the sign-in](enrolling.md#reset-someones-sign-in) of those without a passkey, who can't sign in. Someone whom the other provider no longer let in can't link an account: to let them in again, remove them in **Users**, and [invite them](inviting.md#with-passkeys) |
| at start | `in-file-and-linked` | a warning: the account of someone in the principals file is linked to another user's here, so signing in with it is refused. Take them out of the file, or have that user unlink it |
| at start | `first-admin-link-removed` | a warning: the link for the first admin was made with another sealing key file than this server's. Check that `ACTUAL_ENROLL_KEY_FILE` is the right file, then [make the link again](setup/passkeys.md#6-create-your-passkey), with the server's own settings |
| 403 | `provider-changed` | the app was connected with another `ACTUAL_OIDC_ISSUER` or `ACTUAL_OIDC_CLAIM`. If that was a mistake, put it right and the apps work again. If you moved to another provider, users remove the server from their app and add it again |
| 503 | `connections-unavailable`, `enrollment-unreadable` | the database can't be read: check its folder, and the disk. Nobody is disconnected |

While an app connects or renews, they have `"event":"connect"` and
`"outcome":"failed"`:

| `code` | what it means |
| --- | --- |
| `app-unknown` | the client ID isn't the address of a document, nor one from [**Added apps**](enrolling.md#added-apps) |
| `app-not-allowed` | the app isn't in `ACTUAL_OAUTH_APPS` |
| `app-unreadable`, or one that starts with `document-` | this server couldn't read the app's document: can it reach `claude.ai` and `chatgpt.com`? `document-address-private` means that the name leads to a private network, here often because of a DNS server of your own. `document-host-unknown`, that your DNS servers don't know the name: `/etc/hosts` isn't read. It tries again after a minute |
| `no-copy` | an app that nobody connected asked for a token. If one that was connected gets it, connect it once more: its document's copy in the database was lost or changed |
| `too-many-documents` | many different apps asked within a minute: try again in a while |
| `return-address-refused` | the app asked to be sent back to an address that isn't its own. For one an admin added, compare the return address in **Added apps** |
| `request-malformed` | the app's request lacks something, such as PKCE with `S256`, or is too long |
| `request-over` | the user took over 15 minutes, finished in another browser, connected several apps at once, or the server restarted: they start again from the app |
| `connection-ended` | it was ended while the app connected or renewed |
| `replaced-token-used` | [two went on with the same refresh token](auth/oauth.md#how-long-an-app-stays-connected), so the connection ended. It may have been stolen, or the app was restored from an old copy, or keeps two. The user connects it again |
| `code-used-twice`, `code-expired`, `unknown-code` | the app used its code late, or twice: connect it again |
| `refresh-token-expired`, `unknown-refresh-token` | the connection is over, or was ended: connect it again |
| `app-refused` | the app's request for a token was wrong in another way, such as a mistyped client secret |
| `connections-unavailable`, `unavailable` | the database can't be read or written. The app tries again, and stays connected |
| `unexpected` | this server failed in a way it didn't foresee. The app tries again; if it goes on, [open an issue](https://github.com/carlosrberto/actual-budget-mcp/issues) |
| `not-tidied` | connections that are over couldn't be removed from the database. They let nobody in |

With `"outcome":"ok"`, `declined` means that the user pressed **Don't allow**: the
app was told no, and nothing is wrong.

## The `Origin` check

Requests can include an `Origin` header with the website they come from. This
server refuses unknown origins, and accepts requests without the header.

Anthropic lists, among the causes of a failed connection, [an overly strict
`Origin` check that rejects its
requests](https://claude.com/docs/connectors/building/testing.md). It doesn't
say which `Origin` Claude sends, or when.

If the log says `origin-not-allowed`, do one of these:

- **Have the reverse proxy drop the `Origin` header.** Nothing changes in this
  server. In a Caddyfile:

  ```caddyfile
  reverse_proxy actual-budget-mcp:8080 {
  	header_up -Origin
  }
  ```

- **Allow that site** in `ACTUAL_HTTP_ALLOWED_ORIGINS`, with its scheme, as in
  `https://claude.ai`. That one is a guess: the log doesn't say which `Origin`
  came, but your reverse proxy's log can. It is allowed as an `Origin` only,
  and a token is still needed.

With [the enrollment page](enrolling.md), drop it for `/mcp` alone: the page
needs the header to know its own forms.
