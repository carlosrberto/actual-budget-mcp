# Claude Code

Claude Code can use this server in three ways:

| the server | how you connect |
| --- | --- |
| is a program on your own machine | [over stdio](#over-stdio-for-yourself) |
| runs somewhere else, and you were given a token | [over HTTP, with a token](#over-http-with-a-token) |
| runs somewhere else, and you sign in | [over HTTP, signing in](#over-http-signing-in) |

Whoever runs the server says which of the last two it is. Then
[check that it works](#check-that-it-works).

> **What was tried,** with Claude Code 2.1.355 and 2.1.358: all three, on
> macOS, but signing in on Linux. What this page says it shows or does,
> without a link, is what those versions did; another may differ. Its own docs
> are [Connect Claude Code to tools via
> MCP](https://code.claude.com/docs/en/mcp).

The commands that ask for a secret don't show it, and keep it out of your
shell's history and off the command line. They need `jq`, and work in zsh and
bash. **Run them in a terminal, not from inside a Claude Code session** (as
with `!`): there Claude Code refuses to read a configuration from stdin.

## Over stdio, for yourself

**[The guide](../setup/just-me.md) goes step by step,** and keeps your key in
a file. This is the short way: one command that asks for everything. Your key
then goes in Claude Code's configuration, in plain text.

You need [Node 26](../install.md), and [your API key and the Sync
ID](../actual-key.md).

**On a slow connection,** first run this, which downloads the server now, so
that Claude Code doesn't have to wait for it (it gives up after 30 seconds):

```sh
npx -y -p @carlosrberto/actual-budget-mcp@0.7 true
```

This asks for the Actual server's address, the Sync ID, the API key and the
encryption password. Press Enter at the last one if the budget isn't
end-to-end encrypted.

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

You should see `Added stdio MCP server actual-budget-mcp`. Now
[check that it works](#check-that-it-works).

> [!WARNING]
> Don't use `--scope project`. It writes the configuration, key included, to
> `.mcp.json` in the folder, a file meant to be committed.

What is in the command, and why:

- **`actual-budget-mcp`** is the name Claude Code tells its servers apart by.
  It won't clash with another Actual MCP server you may have.
- **`--scope user`** makes it available in every folder, for you only.
  `--scope local` makes it available in the current folder only.
- **The version** in the package's name is the minor one to run:
  [which to name](../install.md#which-version-to-name), and how to update it.
- **`node -p process.execPath`** gives the full path of the Node you run now.
  Its folder has `npx`, and goes first in the server's `PATH`. So Claude Code
  runs that Node, whatever its own `PATH` is and whatever folder it starts in.
  If you remove that Node version later, add the server again.
- **Not `command -v node`:** with Volta, asdf or mise that is a small program
  that picks a Node per folder. In a project pinned to an older Node, the
  server would refuse to start.
- **`IFS= read`** keeps spaces at either end of what you type: they may be
  part of an encryption password.

### From a build of your own

If you [built the server](../install.md#from-the-source), run the command
above in its folder, with two changes: `--arg entry "$PWD/dist/index.js"`
added after the `--arg bin` line, and these for the command and its
arguments:

```
command: ($bin + "/node"), args: [$entry],
```

### With a principals file

This keeps the key out of Claude Code's configuration. It is [step 6 of the
guide](../setup/just-me.md#6-add-it-to-claude-code), which makes the files
too. If the server is there already, [remove it](#changing-or-removing-it)
first.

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

You should see `Added http MCP server actual-budget-mcp`. Now
[check that it works](#check-that-it-works).

> [!WARNING]
> Don't use `--scope project` here either: it would put your token in a file
> meant to be committed.

## Over HTTP, signing in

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
  address, and takes back the one you end up at ([its
  docs](https://code.claude.com/docs/en/mcp#authenticate-from-the-command-line)).
- If the client has a secret, add `--client-secret`, with nothing after it:
  it asks for it.
- A provider that takes clients it doesn't know needs neither
  `--client-id` nor `--callback-port`.
- Don't also give an `Authorization` header: Claude Code would use that and
  not sign in.

## Both here and on claude.ai

If you added the server to claude.ai as a connector, Claude Code signed in
with that account lists it too, by itself ([its
docs](https://code.claude.com/docs/en/mcp#use-mcp-servers-from-claude-ai)).
You don't need both; the one added here wins when the address is the same.

## Check that it works

1. Go to a folder where you already use Claude Code, and run:

   ```sh
   claude mcp get actual-budget-mcp
   ```

   You should see `Status: ✔ Connected`, and the key or the token as
   `[REDACTED]`.

2. Start Claude Code, in a new session, and ask:

   > Using actual-budget-mcp, what are my account balances?

   Claude Code asks before it runs a tool
   (`mcp__actual-budget-mcp__list_accounts`) the first time.

3. Compare the balances with the ones Actual shows next to each account. The
   totals are its **All accounts**, **On budget** and **Off budget** figures.
   Closed accounts are left out unless you ask for them.

``Not checked (folder not trusted; run `claude` here)`` means that Claude Code
didn't try, as you haven't accepted that folder yet. Run `claude` there once,
and accept it.

**What "connected" proves:**

- **Over stdio,** that your key, Sync ID and encryption password work. The
  server opens your budget once when it starts, and stops if it can't.
- **Over HTTP,** only that your token is good. The server opens no budget
  until a question comes, so a wrong key shows at the first question.

Each question downloads the budget again, so answers include every change
synced to Actual.

> [!WARNING]
> If [writes are on](../writes.md) for you, don't let Claude Code stop asking
> for the tools that change your budget.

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

[Troubleshooting](../troubleshooting.md#claude-code-over-http) has each
message, and what to do.

## When it doesn't connect over stdio

[Troubleshooting](../troubleshooting.md#claude-code-over-stdio) has each
reason, and how to read the server's log.
