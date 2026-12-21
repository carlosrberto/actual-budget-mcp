# actual-budget-mcp

An [MCP](https://modelcontextprotocol.io) server for
[Actual Budget](https://actualbudget.org) that several people can share:
each person reaches only their own budgets, with their own Actual
credentials, from Claude, Claude Code or ChatGPT.

**Status:** in progress. One read-only tool, `list_accounts` (your
accounts, their balances and the totals Actual shows), runs over stdio
for one person, from Claude Code. The plan is
[docs/plans/v1-server.md](docs/plans/v1-server.md).

## Running it from Claude Code

The server runs on your machine as a process Claude Code starts (stdio).
It reads one budget, with an Actual API key you make for yourself, and
never writes to it.

### What you need

- An Actual server, version **26.12 or later** (API keys are new in
  26.12), and an account on it. This server is tested with 26.12.0.
- **Node** 22.14 or later on the 22 line, or 24, or 26
  (`node --version`). On 22.12 and 22.13 it refuses to start.
- **Claude Code** (these steps were checked with 2.1.353), and `git`
  and `jq`.

### 1. Build it

```sh
git clone https://github.com/carlosrberto/actual-budget-mcp.git
cd actual-budget-mcp
npx pnpm@12.30.1 install --frozen-lockfile
npx pnpm@12.30.1 build
```

The server is now `dist/index.js` in this folder. Keep the folder where
it is: Claude Code runs the server from it.

### 2. Make an Actual API key, as yourself

The key is your credential for this server. Make it while signed in to
Actual as **you**, with **your** budget open: a key reaches only the
budget it was made for, and the Actual server enforces that.

1. Open Actual in a browser, sign in, and open your budget.
2. Go to **Settings**, then **General**. Under **Security**, find
   **API keys** and choose **Add key**. (No **API keys** there: the
   budget isn't synced to a server. An error offering **Retry**: the
   server is older than 26.12.)
3. Give it a name you will recognise, such as `Claude Code on my
   laptop`. Leave **Allow bank sync using shared connections**
   unchecked: this server doesn't use it.
4. Choose **Create key**, and copy the key it shows (`actual_` and 43
   more characters). Actual shows it **once**; if you lose it, revoke
   it and make another.

Keep it like a password. Actual has no read-only keys: the key can
read and change the budget it was made for. This server only reads
with it, but anyone holding the key could do more.

If your Actual server's password is changed, every API key on it is
deleted: make a new one, and update Claude Code (step 4 again).

### 3. Find the budget's Sync ID

In Actual, with the budget open: **Settings**, then **Advanced**. Under
**Budget file**, copy the **Sync ID**, not the Budget ID above it.

If the budget uses end-to-end encryption, you will also need its
encryption password: the one Actual asks for when you open the budget
on a new device.

### 4. Add it to Claude Code

Run this in a terminal, in the `actual-budget-mcp` folder, after
changing the URL and the Sync ID to yours. It asks for the API key
without showing it, so the key doesn't land in your shell history or in
the command line. (Not from inside a Claude Code session, as with `!`:
Claude Code 2.1.353 refuses `add-json` from stdin there.) It works in zsh and
bash.

```sh
printf 'Actual API key: '; read -rs key; echo
key="$key" jq -n \
  --arg node "$(command -v node)" \
  --arg entry "$PWD/dist/index.js" \
  --arg url "https://actual.example.com" \
  --arg sync "00000000-0000-4000-8000-000000000000" \
  '{type: "stdio", command: $node, args: [$entry],
    env: {ACTUAL_SERVER_URL: $url, ACTUAL_SYNC_ID: $sync,
          ACTUAL_API_KEY: $ENV.key}}' \
  | claude mcp add-json --scope user actual-budget-mcp -
unset key
```

- The name `actual-budget-mcp` is how Claude Code tells its servers
  apart; it won't clash with another Actual MCP server you may have.
- `--scope user` makes it available in every folder, for you only.
  `--scope local` makes it available in the current folder only. Don't
  use `--scope project`: it writes the configuration, key included, to
  `.mcp.json` in the folder, a file meant to be committed.
- `command -v node` records the full path of the Node you have now, so
  Claude Code runs the same one whatever its own `PATH` is. With a
  version manager, that path may be a version's own folder (nvm): if
  you remove that version later, run step 4 again.

**For an encrypted budget**, ask for the encryption password too, and
add it to `env`:

```sh
printf 'Actual API key: '; read -rs key; echo
printf 'Encryption password: '; read -rs encryption; echo
key="$key" encryption="$encryption" jq -n \
  --arg node "$(command -v node)" \
  --arg entry "$PWD/dist/index.js" \
  --arg url "https://actual.example.com" \
  --arg sync "00000000-0000-4000-8000-000000000000" \
  '{type: "stdio", command: $node, args: [$entry],
    env: {ACTUAL_SERVER_URL: $url, ACTUAL_SYNC_ID: $sync,
          ACTUAL_API_KEY: $ENV.key,
          ACTUAL_ENCRYPTION_PASSWORD: $ENV.encryption}}' \
  | claude mcp add-json --scope user actual-budget-mcp -
unset key encryption
```

To change anything later, remove it and add it again:
`claude mcp remove actual-budget-mcp --scope user`, then step 4.

### 5. Check that it works

```sh
claude mcp get actual-budget-mcp
```

It should say `Status: ✔ Connected`, and show the key as
`[REDACTED]`. **Connected means your key, Sync ID and encryption
password work:** the server opens your budget once when it starts, and
stops if it can't (see below). Run it from a folder Claude Code trusts:
elsewhere it shows `Not checked` and doesn't start the server.

Then start Claude Code and ask, for example:

> Using actual-budget-mcp, what are my account balances?

Claude Code asks before it runs the tool
(`mcp__actual-budget-mcp__list_accounts`) the first time. The balances
should be the ones Actual shows next to each account, and the totals
its **All accounts**, **On budget** and **Off budget** figures. Closed
accounts are left out unless you ask for them. Each question downloads
the budget again, so answers include every change synced to the server.

### What the configuration is

Claude Code passes these to the server as environment variables (step
4 sets them). They are read once at start and then removed from the
server's environment.

| variable | required | what |
| --- | --- | --- |
| `ACTUAL_SERVER_URL` | yes | The Actual server's URL, as you open it in a browser, with `http://` or `https://`. |
| `ACTUAL_API_KEY` | yes | Your Actual API key (step 2). A secret. |
| `ACTUAL_SYNC_ID` | yes | The budget's Sync ID (step 3), not its Budget ID. |
| `ACTUAL_ENCRYPTION_PASSWORD` | no | Only for a budget with end-to-end encryption: its encryption password. A secret. Leave it out otherwise; set but empty is refused. |

The server never takes Actual's server password: in Actual, that
password opens every budget on the server, not one person's. Other
`ACTUAL_` variables, such as `ACTUAL_PASSWORD` from another Actual
tool, are not read; the server warns about them by name in its log.

### Privacy

- **What a tool returns goes to your AI provider.** The answers (your
  account names and balances, and more as tools are added) are sent to
  the model that Claude Code uses: Anthropic's, or the provider you
  configured Claude Code to use. Running the server on your machine
  changes where it runs, not where its answers go.
- **Your key is stored in plain text** in Claude Code's configuration
  (`~/.claude.json`, or `.claude.json` in `CLAUDE_CONFIG_DIR` if you
  set it), as every server's environment is. Anyone who can
  read your files can read it.
- **The server's log** goes to Claude Code, which keeps it (below). It
  names the event, the tool, the outcome and how long it took; never
  the key, the encryption password, what was asked or what was
  answered.
- **To stop using it,** revoke the key in Actual (**Settings**,
  **General**, **Security**, **API keys**, **Revoke**) and run
  `claude mcp remove actual-budget-mcp --scope user`. A revoked key
  stops working at once.

### When it doesn't connect

`claude mcp get actual-budget-mcp` then says `✘ Failed to connect`
(with `Connection closed`).
The reason is in the server's log, which Claude Code keeps per folder
you ran it from. On macOS:

```sh
ls -t ~/Library/Caches/claude-cli-nodejs/*/mcp-logs-actual-budget-mcp/*.jsonl \
  | head -1 | xargs jq -r 'select(.event == "server_stderr") | .error'
```

On Linux the same folder is likely under `~/.cache/claude-cli-nodejs/`
(not checked). Each line of the server's log is JSON: `message` says
what is wrong and which variable to check, `code` is one of these:

| `code` | what it means | what to do |
| --- | --- | --- |
| none, "… is not set" | a required variable is missing or empty | step 4 again, with every value filled in |
| none, "… is wrong" | a value has the wrong shape: a URL without `https://`, something that isn't an API key (a password, a key with a character missing), a Sync ID with spaces | the message names the variable; copy the value again |
| `auth-failed` | Actual refused the key: mistyped, revoked, made on another server, deleted by a server password change, or a server older than 26.12 | make a new key (step 2), then step 4 |
| `budget-not-found` | the key can't reach a budget with that Sync ID: the Budget ID was copied instead, or the key was made for another budget | copy the Sync ID (step 3); make the key with this budget open |
| `encryption-failed` | the budget is encrypted, and `ACTUAL_ENCRYPTION_PASSWORD` is missing or wrong | step 4, encrypted variant |
| `network-failure` | the server couldn't be reached at that URL | open the URL in a browser on this machine; check for a typo, a VPN, or a certificate Node doesn't trust (for a private certificate authority, set `NODE_EXTRA_CA_CERTS` in `env` to its certificate file) |
| `timeout` | the server didn't answer within 20 seconds | as `network-failure`; a server that is up but very slow also lands here |
| `rate-limited` | the Actual server refuses for now after too many failed attempts | fix the key first, then wait before trying again |
| `actual-error` | Actual's library failed without saying why | check that the Actual server is 26.12 (Settings, About) |

Claude Code's own messages:

- `connection timed out after 30000ms`: Claude Code gave up before the
  server answered. The server gives up after 20 seconds and says why,
  so this means something else held it up; `MCP_TIMEOUT=60000 claude`
  waits longer.
- `Connection closed` with no server log: the server didn't start at
  all. Check that the Node path in `claude mcp get` still exists, and
  that `dist/index.js` was built. On an unsupported Node, the server
  says so on stderr and exits.

### Updating

```sh
git pull
npx pnpm@12.30.1 install --frozen-lockfile
npx pnpm@12.30.1 build
```

Then restart Claude Code. The configuration stays as it is.
