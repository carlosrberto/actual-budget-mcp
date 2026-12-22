# actual-budget-mcp

> [!WARNING]
> **Under development, not ready for use yet.** Its tools,
> configuration, files and releases may change without notice or a
> migration path until 1.0. Follow the
> [issues](https://github.com/carlosrberto/actual-budget-mcp/issues)
> for progress.

An [MCP](https://modelcontextprotocol.io) server for
[Actual Budget](https://actualbudget.org) that several people can share:
each person reaches only their own budgets, with their own Actual
credentials, from Claude, Claude Code or ChatGPT.

**Status:** in progress. Ten [read-only tools](#the-tools) run from
Claude Code: over stdio for one person, or over HTTP for several, each with a
token of their own, as a container if you like. Each person's budget is read by a process of their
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
- **pnpm.** A recent pnpm switches itself to the version this repo
  pins in `package.json`'s `packageManager` field. Without pnpm, or if
  yours doesn't switch, run `npx pnpm@<that version>` in place of
  `pnpm` in the commands below.
- **Claude Code** (these steps were checked with 2.1.353), and `git`
  and `jq`.

### 1. Build it

```sh
git clone https://github.com/carlosrberto/actual-budget-mcp.git
cd actual-budget-mcp
pnpm install --frozen-lockfile
pnpm build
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

### The tools

All of them only read. Amounts are written in the budget's currency,
with Actual's sign: money out is negative. Each answer says what it left
out, and why.

| tool | what it answers |
| --- | --- |
| `list_accounts` | Your accounts, their balances and the totals Actual shows. |
| `get_budget_month` | A month as Actual's budget page shows it: what is left to budget, and each category's budgeted amount, activity and balance. |
| `spending_summary` | What was spent in a period, by category, category group, payee or account. |
| `search_transactions` | Transactions by date, account, category, payee, text, size or direction, or those with no category. |
| `get_schedules` | Scheduled payments: when, how much, what is due or missed, and what the next days add up to. |
| `category_trend` | One category month by month, with its monthly average. |
| `net_worth` | Assets, debts and net worth at the end of each month. |
| `list_categories` | Category groups and their categories. |
| `budget_months` | The months the budget has, with each one's totals. |
| `list_payees` | Payees, or those whose name contains some text. |

A transfer between your accounts is not spending, except one with a
category into an off-budget account. Money in with no category is not
taken off spending either: the answer says how much there is.

**"Today" and "this month" are the server's, not yours.** Run from
Claude Code, the server uses your machine's time zone. In a container it
is UTC unless you set `TZ` (see "Running it as a container"). If it
isn't yours, then for some hours a day the server is a day ahead or
behind: a payment due today can read as missed or still to come, and on
a month's last evening or first morning a question without dates is
answered for the wrong month. Over HTTP one time zone serves everyone.

### What the configuration is

Claude Code passes these to the server as environment variables (step
4 sets them). The `ACTUAL_` ones are read once at start and then removed
from the server's environment; `TZ` is Node's own.

| variable | required | what |
| --- | --- | --- |
| `ACTUAL_SERVER_URL` | one person | The Actual server's URL, as you open it in a browser, with http:// or https://. |
| `ACTUAL_API_KEY` | one person | Your Actual API key, made while signed in as you (Settings, General, Security, API keys). A secret. |
| `ACTUAL_SYNC_ID` | one person | The budget's Sync ID (Settings, Advanced, in Actual), not its Budget ID. |
| `ACTUAL_ENCRYPTION_PASSWORD` | no | Only for a budget with end-to-end encryption: its encryption password. Leave it out otherwise; set but empty is refused. A secret. |
| `ACTUAL_PRINCIPALS_FILE` | principals file | Instead of the four above: the path of a principals file, which lists several people and where each one's secrets are (see "Several people"). Not with any of the four. |
| `ACTUAL_PRINCIPAL` | principals file | With ACTUAL_PRINCIPALS_FILE, over stdio: the id of the person this server is for. Not over HTTP, where the token says who is asking. |
| `ACTUAL_START_TIMEOUT_SECONDS` | no | Over stdio: how many seconds the check at start waits for the budget to open: a whole number from 1 to 600, 12 by default. Above 12, raise Claude Code's MCP_TIMEOUT to more than twice it, in milliseconds. |
| `ACTUAL_READ_TIMEOUT_SECONDS` | no | How many seconds one question may take to read the budget, its download included, before the read is stopped: a whole number from 1 to 600, 60 by default. |
| `ACTUAL_HTTP_PORT` | HTTP | Serves over HTTP on this port instead of over stdio, to the people in ACTUAL_PRINCIPALS_FILE: a whole number from 1 to 65535. |
| `ACTUAL_AUTH_MODE` | no | Over HTTP: how the server knows who is asking. `tokens`, the default, is the only mode so far. |
| `ACTUAL_TOKENS_FILE` | HTTP | With the `tokens` mode: the path of the tokens file, which says whose each token is; made and changed with the `token` command. It holds hashes, never a token. |
| `ACTUAL_HTTP_ADDRESS` | no | Over HTTP: the IP address to listen on, 127.0.0.1 (this machine only) by default; 0.0.0.0 for every network, as in a container. |
| `ACTUAL_HTTP_ALLOWED_HOSTS` | no | Over HTTP: the names clients reach this server by, separated by commas, without a scheme or port, such as mcp.example.com. A request for any other name is refused; localhost, 127.0.0.1 and [::1] are always allowed. |
| `TZ` | no | The time zone whose day is "today" in the answers, such as Europe/Lisbon. The machine's by default, which in a container is UTC; a name it doesn't know is read as UTC. |

The server never takes Actual's server password: in Actual, that
password opens every budget on the server, not one person's. Other
`ACTUAL_` variables, such as `ACTUAL_PASSWORD` from another Actual
tool, are not read: the server warns about them by name in its log, and removes them from its environment.

### Several people: a principals file

Instead of the four connection variables, the server can take a
**principals file**: a list of people, each with their own Actual
server, budget and key. Over HTTP it serves all of them (see "Serving
several people over HTTP"); over stdio, one: the one `ACTUAL_PRINCIPAL`
names. The file holds no secret: each person's API
key and encryption password are in files of their own, named by path,
and only the process that reads that person's budget reads them.

```json
{
  "principals": [
    {
      "id": "user-a",
      "serverUrl": "https://actual.example.com",
      "syncId": "the budget's Sync ID",
      "apiKeyFile": "/run/secrets/user-a-actual-key"
    },
    {
      "id": "user-b",
      "serverUrl": "https://actual.example.com",
      "syncId": "the budget's Sync ID",
      "apiKeyFile": "secrets/user-b-actual-key",
      "encryptionPasswordFile": "secrets/user-b-encryption-password"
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

Over stdio, set `ACTUAL_PRINCIPALS_FILE` to the file's path and
`ACTUAL_PRINCIPAL` to an id, and none of `ACTUAL_SERVER_URL`,
`ACTUAL_API_KEY`, `ACTUAL_SYNC_ID` and `ACTUAL_ENCRYPTION_PASSWORD`:
the server refuses to start with both forms.

**How it runs.** Whichever form, the server never loads Actual's
library itself. For each read it starts a separate process for the
person, which reads the key, downloads the budget, answers and ends,
removing its copy of the budget as it goes: over stdio, the first one at
the check the server makes as it starts, then one per question. A person's
questions are read one at a time, up to 20 waiting (one more gets
`busy`); one whose turn is held longer than
`ACTUAL_READ_TIMEOUT_SECONDS` by the one before it fails with
`timeout`, as does a read that takes longer (its process is then
stopped). A process killed or crashed has its copy removed by the
server right after. Why it is built this way:
[decision 0007](docs/decisions/0007-a-worker-per-person.md) and
[decision 0009](docs/decisions/0009-no-free-text-from-the-library.md).

### Serving several people over HTTP

One server for everyone in the principals file. Each person's client
sends a **token**, which says who is asking; a request without a good
one is refused before any budget is touched.

What happens to one question:

```mermaid
sequenceDiagram
    participant C as the user's client
    participant H as HTTP handler
    participant A as auth (tokens)
    participant P as the people served (pool)
    participant Q as the user's queue
    participant W as the user's worker
    participant B as Actual server
    C->>H: POST /mcp, with a token
    Note over H: Refuses a foreign Host or Origin (403)<br/>and any path but /mcp (404)
    H->>A: whose token is it?
    alt no token, or malformed, unknown or for two people
        A-->>H: refused
        H-->>C: 401
    else the tokens file can't be used
        A-->>H: can't tell
        H-->>C: 503
    else one person, the user
        A-->>H: the user
        H->>P: the user's budget?
        opt they aren't among the people the server started with
            P-->>H: nobody by that name
            H-->>C: 403, and it ends here
        end
        P-->>H: their queue
        Note over H: Takes the token off the request,<br/>then reads its body
        H->>Q: a read, please
        alt 20 reads already waiting
            Q-->>H: busy
            H-->>C: 200, with the tool's error, busy
        else their turn, now or after the reads before it
            Q->>W: start, for the user's budget
            W->>B: open the budget, with their Actual key
            B-->>W: the user's budget
            W-->>H: the accounts
            Note over W: Removes its copy of the budget and exits
            H-->>C: 200, with the answer
        end
    end
```

- **First, where the request is for:** a `Host` or `Origin` this server
  doesn't allow is a `403`, and any path but `/mcp` a `404`.
- **Then the token,** against the tokens file as it is at that moment. With no token, or one that is malformed, unknown or
  listed for two people, the answer is `401`; if the file can't be used,
  `503`; if the token's person isn't among those the server started
  with, `403`. The request's body hasn't been read yet, and no budget
  has been touched.
- **Each person has a queue of their own.** One of user A's questions is
  read at a time, and up to 20 more wait. One past that gets the error
  `busy` as the tool's answer. User B's don't wait for them.
- **Each read has a process of its own, the worker,** and only it reads
  that person's Actual key. It opens the budget, gives its answer,
  removes its copy and exits.

**1. Name the files.** The server and the `token` command read the same
variables. In the folder where you built it, in zsh or bash, with
your own paths:

```sh
export ACTUAL_PRINCIPALS_FILE=/etc/actual-budget-mcp/principals.json
export ACTUAL_TOKENS_FILE=/etc/actual-budget-mcp/tokens.json
```

**2. Make a token for each person,** or one for each of their devices:

```sh
node dist/index.js token create user-a --name "User A's laptop"
```

It prints the token (`abm_` and 43 more characters) **once**. Give it to
that person only, as you would a password: whoever has it reads their
budget. The tokens file keeps only its hash, so a lost one is replaced,
not recovered.

```sh
node dist/index.js token list          # id, person, time, name
node dist/index.js token revoke <id>   # stops working at once
```

Neither needs a restart. A change to the principals file does.

Run the `token` command as the user the server runs as (with
`sudo -u`, say, not as root): the tokens file is readable only by
whoever ran it, and a server that can't read it answers everyone with
`HTTP 503`.

**3. Start it:**

```sh
ACTUAL_HTTP_PORT=8080 node dist/index.js
```

It serves MCP at `http://127.0.0.1:8080/mcp`, to this machine only. It
refuses to start if there are no tokens, or if one is for a person who
isn't in the principals file.

To reach it from elsewhere, put a reverse proxy with TLS in front: the
server speaks plain HTTP, and a token sent over it can be read on the
way. Set `ACTUAL_HTTP_ALLOWED_HOSTS` to the name people use, such as
`mcp.example.com`, and have the proxy pass the original `Host` header.
If the proxy isn't on the same machine, also set `ACTUAL_HTTP_ADDRESS`
to `0.0.0.0`. A proxy that checks a server's health can ask
`GET /health`, which answers `200` to anyone, by an allowed name.

**4. Connect Claude Code,** on each person's machine, with their own
token. This asks for the address and the token, and keeps the token out
of your shell history and off the command line (run it in a terminal,
not from inside a Claude Code session):

```sh
printf 'MCP address (https://…/mcp): '; IFS= read -r url
printf 'Token: '; IFS= read -rs token; echo
token="$token" jq -n --arg url "$url" \
  '{type: "http", url: $url,
    headers: {Authorization: ("Bearer " + $ENV.token)}}' \
  | claude mcp add-json --scope user actual-budget-mcp -
unset token
```

Then check it as in step 5 above. **Connected here means the token is
good, not that the budget opens:** the server opens no budget until a
question comes. If it fails, `claude mcp get actual-budget-mcp` says:

| it says | what to do |
| --- | --- |
| `HTTP 401` | the token is mistyped or revoked: make another |
| `HTTP 403`, "This Host is not allowed" | add the name in the address to `ACTUAL_HTTP_ALLOWED_HOSTS`; check that the proxy passes `Host` on |
| `HTTP 403`, "This server doesn't serve you" | the token is for someone added to the principals file since the server started: restart it |
| `HTTP 503`, "can't check tokens now" | the server can't read the tokens file, or it is malformed: check it with `token list`. The token may be fine |
| `Unable to connect` | the server isn't running there, or a proxy or firewall is in the way |

The server's log, on its stderr, says why it refused a request
(`"event":"request"` and a `code`), never the token. If nothing reads
it, the server goes on and drops lines, then says how many
(`"event":"log"`).

### Running it as a container

The image is the HTTP form above, on port 8080: several people, a token
each. For stdio, build it from the source ("Running it from Claude
Code").

Each release is published as `ghcr.io/carlosrberto/actual-budget-mcp`,
from 0.1.0 on, for amd64 and arm64, under its exact version (`0.1.0`)
and its minor one (`0.1`, which moves to each fix). There is no
`latest`: before 1.0, a new minor version may need a change of yours.
To build one yourself instead, in this repository's folder:
`docker build -t actual-budget-mcp .`, and use that name below.

| in the container | what | mount it |
| --- | --- | --- |
| `/config` | `principals.json`, and the secret files it names | read-only |
| `/data` | `tokens.json`, made by the `token` command | the folder, writable: the command replaces the file |
| `/tmp` | each read's copy of the budget, removed when it ends | in memory (`tmpfs`), so a budget is never on disk |

Everything else can be read-only.

**1. Make the two folders,** as the user the server will run as, and
save each person's Actual API key in a file of its own. This asks for it
without showing it:

```sh
mkdir -p -m 700 config config/secrets data
printf "User A's Actual API key: "; IFS= read -rs key; echo
(umask 077; printf '%s' "$key" > config/secrets/user-a-actual-key)
unset key
```

Then write `config/principals.json` (see "Several people"), with paths
relative to it, such as `"apiKeyFile": "secrets/user-a-actual-key"`. Its
`serverUrl` is Actual's address *from the container*, where `localhost`
is the container itself.

**2. Write `compose.yaml`** next to them:

```yaml
services:
  actual-budget-mcp:
    image: ghcr.io/carlosrberto/actual-budget-mcp:0.1
    # Who owns config/ and data/: `id -u` and `id -g` say.
    user: "1000:1000"
    environment:
      # Whose "today" the answers use: a name like Europe/Lisbon. UTC
      # without it.
      TZ: Etc/UTC
      # The name people reach it by, through your reverse proxy.
      ACTUAL_HTTP_ALLOWED_HOSTS: mcp.example.com
    volumes:
      - ./config:/config:ro
      - ./data:/data
    tmpfs: /tmp
    read_only: true
    cap_drop: [ALL]
    security_opt: ["no-new-privileges:true"]
    ports:
      # This machine only: TLS is the reverse proxy's job.
      - "127.0.0.1:8080:8080"
    restart: unless-stopped
```

**Never give it a terminal:** no `tty: true`, no `docker run -t`. Its
log then goes to that terminal, and if nothing reads it the server
stops answering and doesn't end on `docker stop`
([decision 0012](docs/decisions/0012-stateless-http-on-node-http.md)).

**3. Make the tokens, then start it.** It doesn't start until there is
one:

```sh
docker compose run --rm -T actual-budget-mcp token create user-a --name "User A's laptop"
docker compose up -d
docker compose ps       # "healthy" after a few seconds
```

`token list` and `token revoke <id>` run the same way, whether or not
the server is up. Each runs as the `user` above, so the server can read
the file it leaves; don't run them as root. If it isn't healthy,
`docker compose logs` has the reason.

**The same without compose:**

```sh
abm() {
  docker run --user "$(id -u):$(id -g)" --read-only --tmpfs /tmp \
    --cap-drop ALL --security-opt no-new-privileges \
    -v "$PWD/config:/config:ro" -v "$PWD/data:/data" "$@"
}
image=ghcr.io/carlosrberto/actual-budget-mcp:0.1

abm --rm "$image" token create user-a --name "User A's laptop"
abm -d --name actual-budget-mcp --restart unless-stopped \
  -p 127.0.0.1:8080:8080 -e TZ=Etc/UTC \
  -e ACTUAL_HTTP_ALLOWED_HOSTS=mcp.example.com "$image"
docker exec actual-budget-mcp node dist/index.js token list
```

- **Healthy means that the server answers,** not that anyone's budget
  opens: a wrong key or an Actual that is down is that person's alone,
  and in the log.
- The variables in "What the configuration is" work here too, with `-e`
  or `environment`. The image already sets the port, the address and the
  two files' paths.
- **Set `TZ` to where the people are** (`Europe/Lisbon`,
  `America/New_York`), as the server's day is what "today" and "this
  month" mean in the answers. A name it doesn't know is read as UTC.
- **To update,** change the tag if the minor version changed (the
  [releases](https://github.com/carlosrberto/actual-budget-mcp/releases)
  say what is new), then `docker compose pull && docker compose up -d`.
- **To check who built it:** each release carries an attestation that
  GitHub built it from this repository's `main`:

  ```sh
  gh attestation verify oci://ghcr.io/carlosrberto/actual-budget-mcp:0.1.0 \
    --repo carlosrberto/actual-budget-mcp \
    --signer-workflow carlosrberto/actual-budget-mcp/.github/workflows/image.yml \
    --source-ref refs/heads/main
  ```

  Keep the last line: it is what refuses an image made on another branch.
  A tag can be moved, so to run exactly what you checked, name it by its
  digest (`actual-budget-mcp@sha256:...`).

### Privacy

- **What a tool returns goes to your AI provider.** The answers (your
  account names and balances, and more as tools are added) are sent to
  the model that Claude Code uses: Anthropic's, or the provider you
  configured Claude Code to use. Running the server on your machine
  changes where it runs, not where its answers go.
- **Over HTTP, whoever runs the server can read everyone's budget** it
  serves: it holds their keys. Claude Code keeps your token in plain
  text, as it does a key (next).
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

A build from the source (for the container, see its section):

```sh
git pull
pnpm install --frozen-lockfile
pnpm build
```

Then restart Claude Code. The configuration stays as it is.
