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

On a server with a password (one user), changing that password deletes
that user's API keys, yours included: make a new one, and update Claude
Code (step 4 again).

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
the command line. It works in zsh and bash. (Not from inside a Claude
Code session, as with `!`: Claude Code 2.1.353 refuses `add-json` from
stdin there.)

```sh
printf 'Actual API key: '; IFS= read -rs key; echo
key="$key" jq -n \
  --arg node "$(node -p process.execPath)" \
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
- `node -p process.execPath` records the full path of the Node binary
  you run now, so Claude Code runs that one whatever its own `PATH` is
  and whatever folder it starts in. (`command -v node` would record a
  version manager's shim instead, with Volta, asdf or mise, which picks
  a Node per folder: in a project pinned to an older Node, the server
  would refuse to start there.) If you remove that Node version later,
  run step 4 again.
- `IFS= read` keeps spaces at either end of what you type: they may be
  part of an encryption password.

**For an encrypted budget**, ask for the encryption password too, and
add it to `env`:

```sh
printf 'Actual API key: '; IFS= read -rs key; echo
printf 'Encryption password: '; IFS= read -rs encryption; echo
key="$key" encryption="$encryption" jq -n \
  --arg node "$(node -p process.execPath)" \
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

Go to a folder you already use Claude Code in (one it trusts; in the
`actual-budget-mcp` folder it would say `Not checked (folder not
trusted)` and not start the server), and run:

```sh
claude mcp get actual-budget-mcp
```

It should say `Status: ✔ Connected`, and show the key as
`[REDACTED]`. **Connected means your key, Sync ID and encryption
password work:** the server opens your budget once when it starts, and
stops if it can't (see "When it doesn't connect").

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
| `ACTUAL_SERVER_URL` | yes | The Actual server's URL, as you open it in a browser, with http:// or https://. |
| `ACTUAL_API_KEY` | yes | Your Actual API key, made while signed in as you (Settings, General, Security, API keys). A secret. |
| `ACTUAL_SYNC_ID` | yes | The budget's Sync ID (Settings, Advanced, in Actual), not its Budget ID. |
| `ACTUAL_ENCRYPTION_PASSWORD` | no | Only for a budget with end-to-end encryption: its encryption password. Leave it out otherwise; set but empty is refused. A secret. |
| `ACTUAL_START_TIMEOUT_SECONDS` | no | How many seconds the check at start waits for the budget to open: a whole number from 1 to 600, 12 by default. Above 12, raise Claude Code's MCP_TIMEOUT to more than twice it, in milliseconds. |

The server never takes Actual's server password: in Actual, that
password opens every budget on the server, not one person's. Other
`ACTUAL_` variables, such as `ACTUAL_PASSWORD` from another Actual
tool, are not read: the server warns about them by name in its log, and removes them from its environment.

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
- **Claude Code keeps your conversations on disk,** tool answers
  included: as JSONL under `~/.claude/projects/` (in `CLAUDE_CONFIG_DIR`
  if you set it), for 30 days by default (`cleanupPeriodDays` in its
  settings; 1 at least). So your account names and balances stay on
  your machine after you ask. `CLAUDE_CODE_SKIP_PROMPT_HISTORY` turns
  that off (Claude Code's docs: "Sessions" and "The .claude
  directory").
- **The server's log** goes to Claude Code, which keeps it (below). It
  names the event, the tool, the outcome and how long it took; never
  the key, the encryption password, what was asked or what was
  answered.
- **To stop using it,** revoke the key in Actual (**Settings**,
  **General**, **Security**, **API keys**, **Revoke**, then **Revoke
  key** to confirm) and run
  `claude mcp remove actual-budget-mcp --scope user`. A revoked key
  stops working at once.

### When it doesn't connect

`claude mcp get actual-budget-mcp` then says `✘ Failed to connect`.
The reason is in the server's log, which Claude Code keeps per folder
you ran it from. When the server stops at start, Claude Code 2.1.353
starts it a second time (to try an older protocol), so the reason is
usually there twice. On macOS, for the latest attempt:

```sh
command ls -t ~/Library/Caches/claude-cli-nodejs/*/mcp-logs-actual-budget-mcp/*.jsonl \
  | head -1 \
  | xargs jq -r '(.error // .debug // empty) | select(contains("\"event\":"))'
```

(`command ls` skips an `ls` alias, whose decorations would break the
pipe.) It prints what the server wrote on stderr in that attempt, both
runs:
Claude Code keeps the first under `debug` ("stderr of the stdio server
before restarting it") and the second under `error` ("Server stderr").
On Linux the same folder is likely under `~/.cache/claude-cli-nodejs/`
(not checked). Each line of the server's log is JSON: `message` says
what is wrong and which variable to check, `code` is one of these:

| `code` | what it means | what to do |
| --- | --- | --- |
| none, "… is not set" | a required variable is missing or empty | step 4 again, with every value filled in |
| none, "… is wrong" | a value has the wrong shape: a URL without `https://`, something that isn't an API key (a password, a key with a character missing), a Sync ID with spaces, a start timeout that isn't a whole number of seconds | the message names the variable; copy the value again |
| none, "… is set but empty or blank" | `ACTUAL_ENCRYPTION_PASSWORD` is there with nothing in it | leave it out for a budget without encryption (step 4, first variant) |
| `auth-failed` | Actual refused the key: mistyped, revoked, made on another server, deleted by a server password change, or a server older than 26.12 | make a new key (step 2), then step 4 |
| `budget-not-found` | the key can't reach a budget with that Sync ID: the Budget ID was copied instead, or the key was made for another budget | copy the Sync ID (step 3); make the key with this budget open |
| `encryption-failed` | the budget is encrypted, and `ACTUAL_ENCRYPTION_PASSWORD` is missing or wrong | step 4, encrypted variant |
| `network-failure` | the server couldn't be reached at that URL | open the URL in a browser on this machine; check for a typo, a VPN, or a certificate Node doesn't trust (for a private certificate authority, set `NODE_EXTRA_CA_CERTS` in `env` to its certificate file) |
| `timeout` | the budget didn't open within the start timeout (12 seconds unless `ACTUAL_START_TIMEOUT_SECONDS` says otherwise) | as `network-failure`; for a large budget on a slow link, raise `ACTUAL_START_TIMEOUT_SECONDS`, and Claude Code's `MCP_TIMEOUT` with it (below) |
| `rate-limited` | the Actual server is refusing requests from this address for now: it allows 500 a minute, and each start or question takes a few | wait (the message says how long, when the server does), then try again; the URL and the key are fine |
| `actual-error` | Actual's library failed without saying why | check that the Actual server is 26.12 (Settings, General, About) |

A line with `"event":"crash"` ("An unexpected error stopped the
server") means the server failed in a way it doesn't explain, so that
no detail of your budget or server reaches the log. Start it again (in
Claude Code, `/mcp`, then reconnect); if it keeps happening, it is a
bug in this server.

Claude Code's own messages:

- `connection timed out after 30000ms`: Claude Code waits 30 seconds
  in all for a server to connect, both runs included. With the default
  start timeout (12 seconds, twice) the server stops first and says
  why, so you see `Connection closed` and the log above instead. You
  see this message if `ACTUAL_START_TIMEOUT_SECONDS` is above 12 and
  the budget is slow to open: start Claude Code with an `MCP_TIMEOUT`
  (milliseconds) above twice it, plus a few seconds, such as
  `MCP_TIMEOUT=70000 claude` for 30.
- `Connection closed` with nothing from the server in the log: the
  server didn't start at all. Check that the Node path in `claude mcp
  get` still exists, and that `dist/index.js` was built. On an
  unsupported Node, the server says so on stderr and exits.

### Updating

```sh
git pull
npx pnpm@12.30.1 install --frozen-lockfile
npx pnpm@12.30.1 build
```

Then restart Claude Code. The configuration stays as it is.
