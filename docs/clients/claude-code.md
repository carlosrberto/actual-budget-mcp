# Claude Code

Finish a guide first, then connect Claude Code:

| you set it up | go to |
| --- | --- |
| [on your computer](../setup/on-your-computer.md) | [the guide's own step](../setup/on-your-computer.md#claude-code) |
| [on a server, with access tokens](../setup/tokens.md) | [with an access token](#with-an-access-token) |
| [on a server, with passkeys](../setup/passkeys.md) | [the guide's own step](../setup/passkeys.md#8-connect-an-app) |
| [on a server, with sign-in](../setup/sign-in.md) | [with sign-in](#with-sign-in) |

Then [check that it works](#check-that-it-works).

Its own docs are [Connect Claude Code to tools via
MCP](https://code.claude.com/docs/en/mcp).

## With an access token

You need the server's address, such as `https://mcp.example.com/mcp`, and a
token (`abm_` and 43 more characters), which you [make on the
server](../setup/tokens.md#5-create-your-access-token). On the computer with
Claude Code you also need `jq` ([how to install
it](https://jqlang.org/download/)).

This asks for both. It doesn't show the token, and keeps it out of your
shell's history. **Run it in a terminal, not from inside a Claude Code
session** (as with `!`): there Claude Code refuses to read a configuration
from stdin.

```sh
{
  printf 'Server address (https://…/mcp): '; IFS= read -r url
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
> Don't use `--scope project`: it would put your token in `.mcp.json`, a file
> meant to be committed.

## With sign-in

You need the server's address and, usually, a client ID, which names Claude
Code to your sign-in provider. In the guide it is `claude-code`, with the port
3118. With a provider of your own, [register that
client](../auth/oidc.md#register-each-app) there once, with this redirect
address, on a port you choose:

```text
http://localhost:3118/callback
```

Then:

```sh
claude mcp add --transport http --scope user \
  --client-id claude-code --callback-port 3118 \
  actual-budget-mcp https://mcp.example.com/mcp
claude mcp login actual-budget-mcp
```

- Your browser opens at the provider, or at the server's own page if it [makes its own
  tokens](../auth/oauth.md): sign in **as yourself**. On a machine
  without one, add `--no-browser` to the last command. It prints an address.
  Open it in any browser and sign in. The browser ends on a page that fails to
  load: copy that page's address from the address bar, and paste it in the
  terminal ([its
  docs](https://code.claude.com/docs/en/mcp#authenticate-from-the-command-line)).
- If the client has a secret, add `--client-secret`, with nothing after it:
  it asks for it.
- A provider that takes clients it doesn't know needs neither
  `--client-id` nor `--callback-port`. Nor does a server that [makes its own
  tokens](../auth/oauth.md).
- Don't also give an `Authorization` header: Claude Code would use that and
  not sign in.

## If you also use claude.ai

If you added the server to claude.ai as a connector, Claude Code signed in
with that account lists it too, by itself ([its
docs](https://code.claude.com/docs/en/mcp#use-mcp-servers-from-claude-ai)).
You don't need both; the one added here wins when the address is the same.

## Check that it works

1. Go to a folder where you already use Claude Code, and run:

   ```sh
   claude mcp get actual-budget-mcp
   ```

   You should see `Status: ✔ Connected`, and an access token as `[REDACTED]`.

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

- **On your computer,** that your key, Sync ID and encryption password work.
  The server opens your budget once when it starts, and stops if it can't.
- **On a server,** only that your token is good. The server opens no budget
  until a question comes, so a wrong key shows at the first question.

Each question downloads the budget again, so answers include every change
synced to Actual.

> [!WARNING]
> If you [allow the MCP to change your budget](../writes.md), keep Claude
> Code's permission prompts on for the write tools.

See also [What you can ask](../examples.md) and [Who sees your
budget](../privacy.md).

**To add someone else,** see [Invite and remove users](../inviting.md).

## Changing or removing it

```sh
claude mcp remove actual-budget-mcp --scope user
```

To change anything, remove it and add it again. When you remove it for good,
also [revoke the key](../actual-key.md#keeping-the-key-safe), or [revoke
the token](../auth/tokens.md#make-list-and-revoke-tokens). If you signed in at a
provider, the token expires by itself. With [this server's own
tokens](../auth/oauth.md), disconnect it in **Connected apps**.

## Connection problems

Troubleshooting has each message, and what to do: [on your
computer](../troubleshooting.md#claude-code-on-your-computer), or [on a
server](../troubleshooting.md#claude-code-with-a-server).
