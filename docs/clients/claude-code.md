# Claude Code

Claude Code can use this server in every way: [over stdio](#over-stdio-for-yourself),
as a program on your machine, for yourself; or over HTTP, on a server that
someone runs for several people, [with a token of yours](#over-http-with-a-token)
or by [signing in](#over-http-signing-in). Whoever runs it says which.

Checked with Claude Code 2.1.355 on macOS, on 2026-12-22. What this page
says it shows or does, without a link, is what that version did; another
may differ. Its own docs:
[Connect Claude Code to tools via MCP](https://code.claude.com/docs/en/mcp).

You need `jq` for the commands below. They ask for each secret without
showing it, and keep it out of your shell's history and off the command
line. They work in zsh and bash. **Run them in a terminal, not from
inside a Claude Code session** (as with `!`): there Claude Code refuses
to read a configuration from stdin.

## Over stdio, for yourself

You need [Node 26](../install.md), and
[your API key and the Sync ID](../actual-key.md). When to choose this
is in [`stdio`](../auth/stdio.md).

> **Tried with Claude Code:** running it with `npx`, below, on 2026-12-27,
> and a [build of your own](#from-a-build-of-your-own).

First download the server. This prints Node's version, which must start
with `v26`:

```sh
npx -y -p @carlosrberto/actual-budget-mcp@0.7 node --version
```

Then run this, in the same terminal. It asks for the Actual
server's URL (such as `https://actual.example.com`), the Sync ID, the API
key and, for an end-to-end encrypted budget, its encryption password;
press Enter at that last one if the budget isn't encrypted.

```sh
{
  printf 'Actual server URL: '; IFS= read -r url
  printf 'Sync ID: '; IFS= read -r sync
  printf 'Actual API key: '; IFS= read -rs key; echo
  printf 'Encryption password (Enter if none): '; IFS= read -rs encryption; echo
  key="$key" encryption="$encryption" jq -n \
    --arg bin "$(dirname "$(node -p process.execPath)")" \
    --arg url "$url" --arg sync "$sync" \
    '{type: "stdio", command: ($bin + "/npx"),
      args: ["-y", "@carlosrberto/actual-budget-mcp@0.7"],
      env: ({PATH: ($bin + ":/usr/bin:/bin"),
             ACTUAL_SERVER_URL: $url, ACTUAL_SYNC_ID: $sync,
             ACTUAL_API_KEY: $ENV.key}
            + if $ENV.encryption == "" then {}
              else {ACTUAL_ENCRYPTION_PASSWORD: $ENV.encryption} end)}' \
    | claude mcp add-json --scope user actual-budget-mcp -
  unset key encryption
}
```

- The name `actual-budget-mcp` is how Claude Code tells its servers
  apart; it won't clash with another Actual MCP server you may have.
- `--scope user` makes it available in every folder, for you only.
  `--scope local` makes it available in the current folder only. Don't
  use `--scope project`: it writes the configuration, key included, to
  `.mcp.json` in the folder, a file meant to be committed.
- `@0.7` is the minor version to run:
  [which one to name](../install.md#from-npm), and how to update it.
- `node -p process.execPath` gives the full path of the Node you run now.
  Its folder has `npx`, and goes first in the server's `PATH`, so Claude
  Code runs that Node whatever its own `PATH` is and whatever folder it
  starts in. (`command -v node` would give a version manager's shim
  instead, with Volta, asdf or mise, which picks a Node per folder: in a
  project pinned to an older Node, the server would refuse to start
  there.) If you remove that Node version later, add the server again.
- `IFS= read` keeps spaces at either end of what you type: they may be
  part of an encryption password.

Now [check that it works](#check-that-it-works).

### From a build of your own

If you [built the server](../install.md#from-the-source), run the command
above in its folder, with two changes: `--arg entry "$PWD/dist/index.js"`
added after the `--arg bin` line, and these for the command and its
arguments:

```
command: ($bin + "/node"), args: [$entry],
```

### With a principals file

To keep the key out of Claude Code's configuration,
[save it in a file](../actual-key.md#save-it-in-a-file), and name that
file in a
[principals file](../principals.md) with
you in it. This command then holds no secret; put your own path and id in
it. If the server is there already, [remove it](#changing-or-removing-it)
first.

```sh
bin="$(dirname "$(node -p process.execPath)")"
claude mcp add --scope user actual-budget-mcp \
  -e PATH="$bin:/usr/bin:/bin" \
  -e ACTUAL_PRINCIPALS_FILE="$HOME/actual-budget-mcp-files/principals.json" \
  -e ACTUAL_PRINCIPAL=user-a \
  -- "$bin/npx" -y @carlosrberto/actual-budget-mcp@0.7
```

## Over HTTP, with a token

Whoever runs the server gives you two things: its address, such as
`https://mcp.example.com/mcp`, and a token of your own (`abm_` and 43
more characters). How they make one is in [`tokens`](../auth/tokens.md).

```sh
{
  printf 'MCP address (https://…/mcp): '; IFS= read -r url
  printf 'Token: '; IFS= read -rs token; echo
  token="$token" jq -n --arg url "$url" \
    '{type: "http", url: $url,
      headers: {Authorization: ("Bearer " + $ENV.token)}}' \
    | claude mcp add-json --scope user actual-budget-mcp -
  unset token
}
```

The same scopes apply: not `--scope project`, which would put your token
in a file meant to be committed.

## Over HTTP, signing in

> **Not tried yet** with this server: this section comes from Claude
> Code's docs, read on 2026-12-22.

For a server in the [`oidc`](../auth/oidc.md) mode. Whoever runs it gives
you its address, and usually a client ID, which names Claude Code to the
provider you sign in at. They register that client there with this redirect
address, on a port of their choice, here 3118:

```
http://localhost:3118/callback
```

With both, and that port:

```sh
claude mcp add --transport http --scope user \
  --client-id the-client-id --callback-port 3118 \
  actual-budget-mcp https://mcp.example.com/mcp
claude mcp login actual-budget-mcp
```

- Your browser opens at the provider: sign in **as yourself**. On a machine
  without one, `claude mcp login actual-budget-mcp --no-browser` prints the
  address, and takes back the one you end up at
  ([its docs](https://code.claude.com/docs/en/mcp#authenticate-from-the-command-line)).
- If the client has a secret, add `--client-secret`, with nothing after it:
  it asks for it.
- A provider that takes clients it doesn't know needs neither
  `--client-id` nor `--callback-port`.
- Don't also give an `Authorization` header: Claude Code would use that and
  not sign in.

## Both here and on claude.ai

If you added the server to claude.ai as a connector, Claude Code signed
in with that account lists it too, by itself
([its docs](https://code.claude.com/docs/en/mcp#use-mcp-servers-from-claude-ai)).
You don't need both; the one added here wins when the address is the
same.

## Check that it works

Go to a folder you already use Claude Code in (one it trusts; in another
it says ``Not checked (folder not trusted; run `claude` here)`` and
doesn't try), and run:

```sh
claude mcp get actual-budget-mcp
```

It should say `Status: ✔ Connected`, and show the key or the token as
`[REDACTED]`.

- **Over stdio, connected means your key, Sync ID and encryption password
  work:** the server opens your budget once when it starts, and stops if
  it can't.
- **Over HTTP, it means only that your token is good.** The server opens
  no budget until a question comes, so a wrong key shows at the first
  question.

Then start Claude Code and ask, for example:

> Using actual-budget-mcp, what are my account balances?

Claude Code asks before it runs a tool
(`mcp__actual-budget-mcp__list_accounts`) the first time. If
[writes are on](../writes.md) for you, don't
let it stop asking for the tools that change your budget. The balances
should be the ones Actual shows next to each account, and the totals its
**All accounts**, **On budget** and **Off budget** figures. Closed
accounts are left out unless you ask for them. Each question downloads
the budget again, so answers include every change synced to Actual.

[The tools](../tools.md) says what else you can ask, and
[Privacy](../privacy.md) where the answers go.

## Changing or removing it

```sh
claude mcp remove actual-budget-mcp --scope user
```

To change anything, remove it and add it again. When you remove it for
good, also [revoke the key](../actual-key.md#what-to-know-about-the-key),
or ask whoever runs the server to revoke the token. If you signed in, the
token expires by itself.

## When it doesn't connect over HTTP

`claude mcp get actual-budget-mcp` says why. For a `401` or a `403` it
always suggests checking the token; the server's own words come after,
at `Error detail`.

| it says | what to do |
| --- | --- |
| `HTTP 401` | the token is mistyped or revoked: ask for another. If you sign in instead, do it (again): `claude mcp login actual-budget-mcp`; if it goes on, the server's log has [the reason](../auth/oidc.md#when-it-refuses) |
| `HTTP 403`, "This Host is not allowed" | whoever runs the server adds the name in the address to `ACTUAL_HTTP_ALLOWED_HOSTS`, and checks that the reverse proxy passes `Host` on |
| `HTTP 403`, "This server doesn't serve you" | the token is for someone added to the principals file since the server started: it needs a restart. If you signed in: with an account that isn't listed there |
| `HTTP 503`, "can't check tokens now" | the server can't read its tokens file, or the file is malformed: `token list` on the server says which. If you sign in instead, it can't reach the provider. Your token may be fine |
| `Unable to connect` | the server isn't running there, or a proxy or firewall is in the way |
| `ENOTFOUND` | the name in the address doesn't exist: check for a typo |
| "MCP endpoint not found" | the address must end in `/mcp`, with nothing after it |
| "The TLS handshake failed" | the address says `https://`, and what answers there speaks plain HTTP: check the reverse proxy |

## When it doesn't connect over stdio

`claude mcp get actual-budget-mcp` then says `✘ Failed to connect` and
`Connection closed`. The reason is in the server's log, which Claude Code
keeps per folder you ran it from. The reason is usually there twice:
when the server stopped at start, Claude Code 2.1.355 started it once
more. (Its docs don't describe this; they say that its
[retries of a first connection](https://code.claude.com/docs/en/mcp#failed-first-connections)
don't apply to stdio.) On macOS, run `claude mcp get actual-budget-mcp`
and, right after it, this, which shows the latest attempt from any
folder:

```sh
command ls -t ~/Library/Caches/claude-cli-nodejs/*/mcp-logs-actual-budget-mcp/*.jsonl \
  | head -1 \
  | xargs jq -r '(.error // .debug // empty) | select(contains("\"event\":"))'
```

(`command ls` skips an `ls` alias, whose decorations would break the
pipe.) It prints what the server wrote on stderr in that attempt, both
runs: Claude Code keeps the first under `debug` ("stderr of the stdio
server before restarting it") and the second under `error` ("Server
stderr"). On Linux the same folder is likely under
`~/.cache/claude-cli-nodejs/` (not checked).

Each line of the server's log is JSON: `message` says what is wrong and
which variable to check, and `code` is one of these:

| `code` | what it means | what to do |
| --- | --- | --- |
| none, "… is not set" | a required variable is missing or empty | add it again, with every value filled in |
| none, "… is wrong" | a value has the wrong shape: a URL without `https://`, something that isn't an API key (a password, a key with a character missing), a Sync ID with spaces, a start timeout that isn't a whole number of seconds | the message names the variable; copy the value again |
| none, "`ACTUAL_PRINCIPALS_FILE` is wrong" | the file can't be read, or an entry in it is wrong; a key's file that isn't there is one of these | the message names the entry and the field |
| none, "… are both set" | the settings of one person, and a principals file: often one of them comes from the terminal Claude Code was started in | keep one form; `unset` the other in that terminal |
| none, "… is set but empty or blank" | `ACTUAL_ENCRYPTION_PASSWORD` is there with nothing in it | add it again, pressing Enter at the encryption password if the budget isn't encrypted |
| `auth-failed` | Actual refused the key: mistyped, revoked, made on another server, deleted by a server password change, or a server older than 26.12 | [make a new key](../actual-key.md), then add it again |
| `budget-not-found` | the key can't reach a budget with that Sync ID: the Budget ID was copied instead, or the key was made for another budget | copy the Sync ID; make the key with this budget open |
| `encryption-failed` | the budget is encrypted, and `ACTUAL_ENCRYPTION_PASSWORD` is missing or wrong | add it again, with the right encryption password |
| `network-failure` | the server couldn't be reached at that URL | open the URL in a browser on this machine; check for a typo, a VPN, or a certificate Node doesn't trust (for a private certificate authority, set `NODE_EXTRA_CA_CERTS` in `env` to its certificate file) |
| `timeout` | the budget didn't open within the start timeout (12 seconds unless `ACTUAL_START_TIMEOUT_SECONDS` says otherwise) | as `network-failure`; for a large budget on a slow link, raise `ACTUAL_START_TIMEOUT_SECONDS`, and Claude Code's `MCP_TIMEOUT` with it (below) |
| `rate-limited` | the Actual server is refusing requests from this address for now: it allows 500 a minute, and each start or question takes a few | wait (the message says how long, when the server does), then try again; the URL and the key are fine |
| `actual-error` | Actual's library failed without saying why | check that the Actual server is 26.12 (Settings, General, About) |
| `credential-unreadable` | with a principals file: a key or password file can't be read, or is empty | the message names the field; check the file and its permissions |
| `worker-failed` | the process reading the budget stopped unexpectedly | start again; if it keeps happening, it is a bug in this server |
| `busy` | too many questions for this budget were already waiting their turn (one is read at a time) | ask again once the answers before it have come |

Lines with `"event":"worker"` say when the process reading the budget
started and stopped, and, as `worker-output`, that it wrote something on
stderr (Actual's library's warnings): only how many lines, never what
they said, as it may name a path; one such line per process, at its end.

A line with `"event":"crash"` ("An unexpected error stopped the server")
means the server failed in a way it doesn't explain, so that no detail of
your budget or server reaches the log. Start it again (in Claude Code,
`/mcp`, then reconnect); if it keeps happening, it is a bug in this
server.

Claude Code's own messages:

- `connection timed out after 30000ms`: Claude Code waits 30 seconds in
  all for a server to connect, both runs included. With the default start
  timeout (12 seconds, twice) the server stops first and says why, so you
  see `Connection closed` and the log above instead. You see this message
  if `ACTUAL_START_TIMEOUT_SECONDS` is above 12 and the budget is slow to
  open: start Claude Code with an `MCP_TIMEOUT` (milliseconds) above twice
  it, plus a few seconds, such as `MCP_TIMEOUT=70000 claude` for 30.
- `Connection closed` with nothing from the server in the log: the server
  didn't start at all. Check that the path in `claude mcp get` still
  exists and, for a build of your own, that `dist/index.js` is there.
  What npm says, and what the server says on an unsupported Node, is plain
  text on stderr: the command above then prints nothing; without its
  `select(…)` it shows the lines. `command not found` from `npx` means that
  Claude Code runs in a clone of this repository, where npm takes the name
  for the folder's own project: use a build of your own there.
- A first start that takes too long may be the download: run the `npx`
  command at the top of this page once in a terminal.
