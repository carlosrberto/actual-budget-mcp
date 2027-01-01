# Settings

Every setting is an environment variable. The [guides](setup/README.md)
already include the ones you need.

**Where to set them:**

| the server is started by | set them |
| --- | --- |
| your AI app, on your computer | in the app's configuration, under `env` ([an example](setup/on-your-computer.md#your-ai-app)); for Claude Code, `-e NAME=value` in [the command that adds it](setup/on-your-computer.md#claude-code), but never a key or a password |
| Docker | in `compose.yaml`, under `environment`: `NAME: value` ([an example](setup/tokens.md#4-write-the-compose-file)) |
| you, in a terminal | with `export NAME=value` before you start it |

> [!WARNING]
> **Never type a key or a password in a command,** with `-e` or `export`: it
> stays in your shell's history. Save it in a file, [without showing
> it](actual-key.md#save-it-in-a-file), and name the file in the
> [principals file](principals.md).

A change needs a restart. The `ACTUAL_` ones are read once at start and then
removed from the server's environment; `TZ` is Node's own.

**In the "required" column:**

| it says | the setting is needed |
| --- | --- |
| *one user* | for [a single user with no files](#a-single-user-with-no-files) |
| *principals file* | with [the principals file](principals.md), as on your computer and with access tokens |
| *the page* | with [the enrollment page](enrolling.md), as in the guides with passkeys and with sign-in |

With `ACTUAL_ENROLL_SIGN_IN` set to `passkeys` there is no provider, so those
marked "Not with passkeys alone" aren't needed, and must not be set. With `both`,
they are needed.

Those for HTTP are required only with `ACTUAL_HTTP_PORT` set.

| variable | required | what |
| --- | --- | --- |
| `ACTUAL_SERVER_URL` | one user | The Actual server's URL, as you open it in a browser, with http:// or https://. |
| `ACTUAL_API_KEY` | one user | Your Actual API key, made while signed in as you (Settings, General, Security, API keys). A secret. |
| `ACTUAL_SYNC_ID` | one user | The budget's Sync ID (Settings, Advanced, in Actual), not its Budget ID. |
| `ACTUAL_ENCRYPTION_PASSWORD` | no | Only for a budget with end-to-end encryption: its encryption password. Leave it out otherwise; set but empty is refused. A secret. |
| `ACTUAL_WRITES` | no | `true` offers the tools that change your budget too; off by default (`false`). With a principals file, each user's entry says it instead. |
| `ACTUAL_PRINCIPALS_FILE` | principals file | Instead of the five above: the path of a principals file, which lists several users and where each one's secrets are (see docs/principals.md). Not with any of the five. |
| `ACTUAL_PRINCIPAL` | principals file | With ACTUAL_PRINCIPALS_FILE, over stdio: the id of the user this server is for. Not over HTTP, where the request says who is asking. |
| `ACTUAL_START_TIMEOUT_SECONDS` | no | Over stdio: how many seconds the check at start waits for the budget to open: a whole number from 1 to 600, 12 by default. Above 12, raise Claude Code's MCP_TIMEOUT to more than twice it, in milliseconds. |
| `ACTUAL_READ_TIMEOUT_SECONDS` | no | How many seconds one question may take to read the budget, its download included, before the read is stopped: a whole number from 1 to 600, 60 by default. |
| `ACTUAL_HTTP_PORT` | HTTP | Serves over HTTP on this port instead of over stdio, to the users in ACTUAL_PRINCIPALS_FILE: a whole number from 1 to 65535. |
| `ACTUAL_AUTH_MODE` | no | Over HTTP: how the server knows who is asking: `tokens`, the default, by a token you made for them; `oidc`, by their signing in at your OAuth provider; `oauth`, by tokens this server gives an app once its user signs in, at your OAuth provider or with a passkey, and allows it. |
| `ACTUAL_TOKENS_FILE` | HTTP, `tokens` | The path of the tokens file, which says whose each token is; made and changed with the `token` command. It holds hashes, never a token. No other mode reads it. |
| `ACTUAL_OIDC_ISSUER` | HTTP, `oidc` or `oauth` | The OAuth provider users sign in at: its issuer, exactly as its discovery document has it, with https://. Not with passkeys alone. |
| `ACTUAL_PUBLIC_URL` | HTTP, `oidc` or `oauth` | This server's address as users give it to their AI app, such as https://mcp.example.com/mcp. Its name must be in ACTUAL_HTTP_ALLOWED_HOSTS too. |
| `ACTUAL_OIDC_AUDIENCE` | no | With the `oidc` mode: what the provider puts in a token's `aud` for this server, and for nothing else; several are separated by commas. ACTUAL_PUBLIC_URL by default. |
| `ACTUAL_OIDC_CLAIM` | no | With the `oidc` and `oauth` modes: the provider's claim that says who someone is, compared with each user's `oidcIdentity` in the principals file. `sub` by default; a JSON Pointer, such as /federated_claims/user_id, for one inside another. |
| `ACTUAL_OIDC_SCOPES` | no | With the `oidc` mode: the scopes clients are told to ask the provider for, separated by spaces. `openid` by default; add those your claim or audience needs. |
| `ACTUAL_OAUTH_SIGNING_KEY_FILE` | HTTP, `oauth` | The path of the file with the key that signs the tokens this server gives, as `enrollment new-signing-key` prints one. Not in the database's folder. |
| `ACTUAL_OAUTH_APPS` | no | With the `oauth` mode: the only AI apps that may be connected, besides those an admin adds: the addresses of their client ID documents, separated by commas. Any app by default. It doesn't disconnect those connected already. |
| `ACTUAL_OAUTH_MAX_DAYS` | no | With the `oauth` mode: how many days an app stays connected before its user has to allow it again, however much it is used: a whole number from 1 to 365, 180 by default. It counts for those connected already too. |
| `ACTUAL_OAUTH_TOKEN_MINUTES` | no | With the `oauth` mode: how many minutes an access token works before the app renews it, which it does by itself: a whole number from 1 to 60, 60 by default. Disconnecting an app doesn't wait for it. |
| `ACTUAL_OAUTH_BROWSER_URL` | no | With the `oauth` mode: another address of this server, for the pages that only your users' browsers open, such as `https://budgets.example.com`, with no `/` at its end. It may be one that only your network reaches. The public address by default. Its host must be in `ACTUAL_HTTP_ALLOWED_HOSTS` too. |
| `ACTUAL_HTTP_ADDRESS` | no | Over HTTP: the IP address to listen on, 127.0.0.1 (this machine only) by default; 0.0.0.0 for every network, as in a container. |
| `ACTUAL_HTTP_ALLOWED_HOSTS` | no | Over HTTP: the names clients reach this server by, separated by commas, without a scheme or port, such as mcp.example.com. A request for any other name is refused; localhost, 127.0.0.1 and [::1] are always allowed. |
| `ACTUAL_HTTP_ALLOWED_ORIGINS` | no | Over HTTP: websites a request may say it comes from (its `Origin` header), besides the names above, separated by commas, each with its scheme, such as https://client.example.com. Only for a client whose requests are refused with `origin-not-allowed`. |
| `ACTUAL_ENROLL_DATABASE` | no | Turns on the page where users enroll themselves, with the `oidc` or `oauth` mode: the path of the database it keeps them in, made if it isn't there, in a folder that is. ACTUAL_PRINCIPALS_FILE may then be left out. |
| `ACTUAL_ENROLL_KEY_FILE` | the page | The path of the file with the key that seals users' Actual keys in the database, as `enrollment new-key` prints one. Not in the database's folder. |
| `ACTUAL_ENROLL_SERVER_URL` | the page | The Actual server of everyone who enrolls, as this server reaches it, with http:// or https://. Changing it asks everyone for a key again. |
| `ACTUAL_ENROLL_SIGN_IN` | no | How users sign in to the page: `provider`, the default, at your OAuth provider; `passkeys`, to this server itself, with no provider; or `both`, where users have one account and sign in either way. The last two are only with the `oauth` mode. With `passkeys`, the settings about a provider can't be set, nor ACTUAL_PRINCIPALS_FILE. |
| `ACTUAL_ENROLL_CLIENT_ID` | the page | The page's own client at the OAuth provider, not the one users' AI apps use, nor one of ACTUAL_OIDC_AUDIENCE. Not with passkeys alone. |
| `ACTUAL_ENROLL_CLIENT_SECRET_FILE` | no | The path of a file with that client's secret; left out for a public client. |
| `ACTUAL_ENROLL_SCOPES` | no | The scopes the page asks the provider for, separated by spaces: `openid profile email` by default. `openid` must be one; add what the claims below need. |
| `ACTUAL_ENROLL_CLAIM` | no | The claim of a sign-in that the two lists below are about: `groups` by default, or a JSON Pointer to one inside another. `email` counts only when the provider says it is verified. |
| `ACTUAL_ENROLL_ALLOWED` | the page | Who may enroll: the values of that claim, separated by commas, such as the name of a group. There is no way to say everyone. Not with passkeys alone, where an admin invites each user. |
| `ACTUAL_ENROLL_ADMINS` | the page | Who may see the users enrolled, stop them, and turn their writes on: values of the same claim, separated by commas. Not with passkeys alone. |
| `ACTUAL_ENROLL_DETAILS_FILE` | no | Only with the `oidc` mode: the path of a file with what users must type in their AI app, such as a client ID, which the page shows to whoever is enrolled, in a box per app if it names them (see docs/enrolling.md). |
| `TZ` | no | The time zone whose day is "today" in the answers, such as Europe/Lisbon. The machine's by default, which in a container is UTC; a name it doesn't know is read as UTC. |

## Ignored settings

The server never takes Actual's server password: in Actual, that password opens
every budget on the server, not one user's. Other `ACTUAL_` variables, such as
`ACTUAL_PASSWORD` from another Actual tool, are not read: the server warns
about them by name in its log, and removes them from its environment.

## A single user with no files

The [guide](setup/on-your-computer.md) keeps your key in a file of its own.
You can give the key in your AI app's configuration instead, with no file at
all.

> [!WARNING]
> Your key is then in that configuration, in plain text. Anyone who can read
> it can read **and change** your budget. Don't share it, or put it in a
> repository. In Claude Code, don't use `--scope project`, which writes it to
> `.mcp.json` in the folder, a file meant to be committed.

You need [Homebrew or Node 26](install.md) on the computer the app runs on, and
[an API key and the Sync ID](actual-key.md). Tell the app this:

| what | with Homebrew | with npm |
| --- | --- | --- |
| command | what `echo "$(brew --prefix actual-budget-mcp)/bin/actual-budget-mcp"` prints | `npx`, by the full path of the one beside Node 26 |
| arguments | none | `-y` and `@carlosrberto/actual-budget-mcp@latest` ([or another version](install.md#choosing-a-version)) |
| `PATH`, in the environment | not needed | starting with Node 26's folder |

With either, the environment also has `ACTUAL_SERVER_URL`, `ACTUAL_API_KEY`,
`ACTUAL_SYNC_ID` and, only for an encrypted budget, `ACTUAL_ENCRYPTION_PASSWORD`.

Write them in the app's configuration file, in an editor. Don't add the key
with a command such as `claude mcp add -e`, which leaves it in your shell's
history too.

This prints Node's folder: `dirname "$(node -p process.execPath)"`.

- **Leave `ACTUAL_ENCRYPTION_PASSWORD` out** if the budget isn't encrypted.
  Set but empty, it is refused.
- **A new value needs a restart** of the server: the variables are read once,
  as the app starts it. With a key's file, a new key is picked up at the next
  question.
- **Not both forms.** The server refuses to start with these and a principals
  file.
- **For several budgets** you need [the
  file](principals.md#several-budgets-for-one-user).
