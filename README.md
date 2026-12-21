# actual-budget-mcp

An [MCP](https://modelcontextprotocol.io) server for
[Actual Budget](https://actualbudget.org) that several people can share:
each person reaches only their own budgets, with their own Actual
credentials, from Claude, Claude Code or ChatGPT.

**Status:** in progress. One read-only tool, `list_accounts` (your
accounts, their balances and the totals Actual shows), runs over stdio
from Claude Code, for one person or for one of several listed in a
principals file. Each person's budget is read by a process of their
own, which alone holds their key. The plan is
[docs/plans/v1-server.md](docs/plans/v1-server.md).

## Running it from Claude Code

The server runs on your machine as a process Claude Code starts (stdio).
It reads one budget, with an Actual API key you make for yourself, and
never writes to it.

### What you need

- An Actual server, version **26.12 or later** (API keys are new in
  26.12), and an account on it. This server is tested with 26.12.0.
- **Node 26** (`node --version`); on any other line it refuses to
  start. If your system has another Node, a version manager installs 26
  beside it: the repo's `.node-version` names the line for fnm, mise,
  nodenv and similar, and `package.json` pins it for Volta, so in this
  folder `node` is 26. Step 4 records that Node's full path, so Claude
  Code runs it wherever it starts.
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

Run this in a terminal, in the `actual-budget-mcp` folder. It asks for
the server's URL (such as `https://actual.example.com`), the Sync ID,
the API key and, for an end-to-end encrypted budget, its encryption
password; press Enter at that last one if the budget isn't encrypted.
The key and the password aren't shown as you type, and none of it lands
in your shell history or on the command line. It works in zsh and bash.
(Not from inside a Claude Code session, as with `!`: Claude Code
2.1.353 refuses `add-json` from stdin there.)

```sh
printf 'Actual server URL: '; IFS= read -r url
printf 'Sync ID: '; IFS= read -r sync
printf 'Actual API key: '; IFS= read -rs key; echo
printf 'Encryption password (Enter if none): '; IFS= read -rs encryption; echo
key="$key" encryption="$encryption" jq -n \
  --arg node "$(node -p process.execPath)" \
  --arg entry "$PWD/dist/index.js" \
  --arg url "$url" --arg sync "$sync" \
  '{type: "stdio", command: $node, args: [$entry],
    env: ({ACTUAL_SERVER_URL: $url, ACTUAL_SYNC_ID: $sync,
           ACTUAL_API_KEY: $ENV.key}
          + if $ENV.encryption == "" then {}
            else {ACTUAL_ENCRYPTION_PASSWORD: $ENV.encryption} end)}' \
  | claude mcp add-json --scope user actual-budget-mcp -
unset key encryption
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
| `ACTUAL_SERVER_URL` | one person | The Actual server's URL, as you open it in a browser, with http:// or https://. |
| `ACTUAL_API_KEY` | one person | Your Actual API key, made while signed in as you (Settings, General, Security, API keys). A secret. |
| `ACTUAL_SYNC_ID` | one person | The budget's Sync ID (Settings, Advanced, in Actual), not its Budget ID. |
| `ACTUAL_ENCRYPTION_PASSWORD` | no | Only for a budget with end-to-end encryption: its encryption password. Leave it out otherwise; set but empty is refused. A secret. |
| `ACTUAL_PRINCIPALS_FILE` | principals file | Instead of the four above: the path of a principals file, which lists several people and where each one's secrets are (see "Several people"). Not with any of the four. |
| `ACTUAL_PRINCIPAL` | principals file | With ACTUAL_PRINCIPALS_FILE: the id of the person this server is for. |
| `ACTUAL_START_TIMEOUT_SECONDS` | no | How many seconds the check at start waits for the budget to open: a whole number from 1 to 600, 12 by default. Above 12, raise Claude Code's MCP_TIMEOUT to more than twice it, in milliseconds. |
| `ACTUAL_READ_TIMEOUT_SECONDS` | no | How many seconds one question may take to read the budget, its download included, before the read is stopped: a whole number from 1 to 600, 60 by default. |

The server never takes Actual's server password: in Actual, that
password opens every budget on the server, not one person's. Other
`ACTUAL_` variables, such as `ACTUAL_PASSWORD` from another Actual
tool, are not read: the server warns about them by name in its log, and removes them from its environment.

### Several people: a principals file

Instead of the four connection variables, the server can take a
**principals file**: a list of people, each with their own Actual
server, budget and key. It is the form a shared deployment will use
(HTTP, later); over stdio it serves one of them, the one
`ACTUAL_PRINCIPAL` names. The file holds no secret: each person's API
key and encryption password are in files of their own, named by path,
and only the process that reads that person's budget reads them.

```json
{
  "principals": [
    {
      "id": "ana",
      "serverUrl": "https://actual.example.com",
      "syncId": "the budget's Sync ID",
      "apiKeyFile": "/run/secrets/ana-actual-key"
    },
    {
      "id": "ben",
      "serverUrl": "https://actual.example.com",
      "syncId": "the budget's Sync ID",
      "apiKeyFile": "secrets/ben-actual-key",
      "encryptionPasswordFile": "secrets/ben-encryption-password"
    }
  ]
}
```

- `id`: a short name in lowercase letters, digits, `.`, `_` and `-`,
  unique in the file. The log names the person by it.
- `apiKeyFile`, `encryptionPasswordFile` (only for an encrypted
  budget): a relative path is from the principals file's folder. The
  key file holds the key alone (spaces and line breaks around it are
  ignored); the password file holds the password, and only a final
  line break is dropped. Make them readable by the server's user only
  (`chmod 600`).
- Any other field is refused, a key written into the file included: so
  is an empty list, or two entries with one id. A refusal names the
  entry and the field, never a value.

Then set `ACTUAL_PRINCIPALS_FILE` to the file's path and
`ACTUAL_PRINCIPAL` to an id, and none of `ACTUAL_SERVER_URL`,
`ACTUAL_API_KEY`, `ACTUAL_SYNC_ID` and `ACTUAL_ENCRYPTION_PASSWORD`:
the server refuses to start with both forms.

**How it runs.** Whichever form, the server never loads Actual's
library itself. For each read it starts a separate process for the
person, which reads the key, downloads the budget, answers and ends,
removing its copy of the budget as it goes: the first one at the check
the server makes as it starts, then one per question. A person's
questions are read one at a time, up to 8 waiting (one more gets
`busy`); one whose turn is held longer than
`ACTUAL_READ_TIMEOUT_SECONDS` by the one before it fails with
`timeout`, as does a read that takes longer (its process is then
stopped). A process killed or crashed has its copy removed by the
server right after. Why it is built this way:
[decision 0007](docs/decisions/0007-a-worker-per-person.md) and
[decision 0009](docs/decisions/0009-no-free-text-from-the-library.md).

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
  names the event, the person (`default`, or the principals file's
  id), the tool, the outcome and how long it took; never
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
(not checked). Lines with `"event":"worker"` say when the process
reading the budget started and stopped, and, as `worker-output`, that
it wrote something on stderr (Actual's library's warnings): only how
many lines, never what they said, as it may name a path; one such
line per process, at its end. Each line of the server's log is JSON: `message` says what is wrong and which variable to check,
`code` is one of these:

| `code` | what it means | what to do |
| --- | --- | --- |
| none, "… is not set" | a required variable is missing or empty | step 4 again, with every value filled in |
| none, "… is wrong" | a value has the wrong shape: a URL without `https://`, something that isn't an API key (a password, a key with a character missing), a Sync ID with spaces, a start timeout that isn't a whole number of seconds | the message names the variable; copy the value again |
| none, "… is set but empty or blank" | `ACTUAL_ENCRYPTION_PASSWORD` is there with nothing in it | step 4 again, pressing Enter at the encryption password if the budget isn't encrypted |
| `auth-failed` | Actual refused the key: mistyped, revoked, made on another server, deleted by a server password change, or a server older than 26.12 | make a new key (step 2), then step 4 |
| `budget-not-found` | the key can't reach a budget with that Sync ID: the Budget ID was copied instead, or the key was made for another budget | copy the Sync ID (step 3); make the key with this budget open |
| `encryption-failed` | the budget is encrypted, and `ACTUAL_ENCRYPTION_PASSWORD` is missing or wrong | step 4 again, with the right encryption password |
| `network-failure` | the server couldn't be reached at that URL | open the URL in a browser on this machine; check for a typo, a VPN, or a certificate Node doesn't trust (for a private certificate authority, set `NODE_EXTRA_CA_CERTS` in `env` to its certificate file) |
| `timeout` | the budget didn't open within the start timeout (12 seconds unless `ACTUAL_START_TIMEOUT_SECONDS` says otherwise) | as `network-failure`; for a large budget on a slow link, raise `ACTUAL_START_TIMEOUT_SECONDS`, and Claude Code's `MCP_TIMEOUT` with it (below) |
| `rate-limited` | the Actual server is refusing requests from this address for now: it allows 500 a minute, and each start or question takes a few | wait (the message says how long, when the server does), then try again; the URL and the key are fine |
| `actual-error` | Actual's library failed without saying why | check that the Actual server is 26.12 (Settings, General, About) |
| `credential-unreadable` | with a principals file: a key or password file is missing, unreadable or empty | the message names the field; check the file and its permissions |
| `worker-failed` | the process reading the budget stopped unexpectedly | start again; if it keeps happening, it is a bug in this server |
| `busy` | too many questions for this budget were already waiting their turn (one is read at a time) | ask again once the answers before it have come |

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
