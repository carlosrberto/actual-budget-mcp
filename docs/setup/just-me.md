# Set it up for yourself, with Claude Code

For one person who uses Claude Code on their own computer. If someone else will
use it too, or you want it on claude.ai or your phone,
[another setup](README.md) fits better.

**At the end** you can ask Claude Code "What are my account balances?" and it
answers from your budget. It can read the budget and change nothing.

Claude Code will start a small program on your computer, the server. It speaks
[MCP](https://modelcontextprotocol.io), the protocol that lets an AI app use
other programs. The program fetches your budget from your Actual server each
time you ask something. What it answers goes to the AI provider behind
Claude Code: read [Privacy](../privacy.md) first if you haven't.

## What you need

- **Claude Code,** already working. `claude --version` prints its version.
- **An Actual server,** version 26.12 or later, with your budget synced to it.
  You need its address, the one you open in the browser.
- **Node 26.** If you don't have it, get it from
  [nodejs.org](https://nodejs.org/en/download).
- **macOS or Linux.** Windows is untested.

Everything goes in one folder, `actual-budget-mcp-files`, in your home folder.

## 1. Check your Node

Open a terminal. Use it for all the steps.

```sh
node --version
```

You should see a version that starts with `v26`. The server doesn't start on
any other.

## 2. Download the server

```sh
npx -y -p @carlosrberto/actual-budget-mcp@0.7 node --version
```

You should see your Node's version again, perhaps with notes from npm around
it. The first time takes a while: this is the download. Doing it now
means that Claude Code won't have to wait for it.

## 3. Make an API key in Actual

An API key is what lets the server open your budget, instead of a password.

1. In Actual, open **the budget you want to ask about**. The key will open that
   one only.
2. Go to **Settings**, **General**. Under **Security**, find **API keys** and
   choose **Add key**.
3. Name it, for example `Claude Code on my laptop`. Leave **Allow bank sync
   using shared connections** unchecked. Choose **Create key**.
4. Leave the key on the screen. Actual shows it only once, and the next step
   needs it.

There is no **API keys** there? See
[the key's own page](../actual-key.md#make-an-api-key-as-yourself).

## 4. Save the key in a file

Copy all of this, paste it in the terminal and press Enter. When it asks for
the key, paste the key and press Enter again. Nothing appears as you paste the
key: that is on purpose.

```sh
{
  files="$HOME/actual-budget-mcp-files"
  mkdir -p -m 700 "$files" "$files/config" "$files/config/secrets"
  printf 'Actual API key: '; IFS= read -rs key; echo
  (umask 077; printf '%s' "$key" > "$files/config/secrets/user-a-actual-key")
  unset key
  wc -c < "$files/config/secrets/user-a-actual-key"
}
```

You should see `50`, the number of characters in a key. With any other number,
run it again and copy the whole key.

> [!WARNING]
> Whoever has this key can read **and change** your budget. Don't paste it in a
> chat, with Claude Code either. This file is readable by you only.

## 5. Say which budget it is

In Actual, with the same budget open, go to **Settings**, **Advanced**. Under
**Budget file**, copy the **Sync ID**. It is not the Budget ID, which is just
above it.

Then save this as `principals.json` in `actual-budget-mcp-files/config`, with
any text editor:

```json
{
  "principals": [
    {
      "id": "user-a",
      "serverUrl": "https://actual.example.com",
      "syncId": "00000000-0000-0000-0000-000000000000",
      "apiKeyFile": "secrets/user-a-actual-key"
    }
  ]
}
```

Replace two values, and leave the rest as it is:

| in the file | put |
| --- | --- |
| `https://actual.example.com` | your Actual server's address, with `https://` or `http://` |
| `00000000-0000-0000-0000-000000000000` | your Sync ID |

A *principal* is a person the server answers to. Here there is one, you, called
`user-a`. The file only says where your key is, so the key never goes in Claude
Code's own configuration. (If you would rather have no files, and the key in
that configuration, there is [one command for
it](../clients/claude-code.md#over-stdio-for-yourself).)

**Is your budget end-to-end encrypted?** Then it needs
[one more file and one more line](#if-your-budget-is-encrypted).

## 6. Check that it opens your budget

This starts the server once, by hand. It opens the budget and stops:

```sh
ACTUAL_PRINCIPALS_FILE="$HOME/actual-budget-mcp-files/config/principals.json" \
ACTUAL_PRINCIPAL=user-a \
npx -y @carlosrberto/actual-budget-mcp@0.7 < /dev/null
```

You should see two lines, and the second has `"event":"start","outcome":"ok"`:

```
{"time":"…","level":"info","event":"worker","message":"Started a worker.","principal":"user-a"}
{"time":"…","level":"info","event":"start","outcome":"ok","durationMs":489,"principal":"user-a"}
```

If it says `"outcome":"failed"` or `"level":"error"`, its `message` says what to
correct. [The usual ones](#if-something-goes-wrong) are below.

## 7. Add it to Claude Code

```sh
bin="$(dirname "$(node -p process.execPath)")"
claude mcp add --scope user actual-budget-mcp \
  -e PATH="$bin:/usr/bin:/bin" \
  -e ACTUAL_PRINCIPALS_FILE="$HOME/actual-budget-mcp-files/config/principals.json" \
  -e ACTUAL_PRINCIPAL=user-a \
  -- "$bin/npx" -y @carlosrberto/actual-budget-mcp@0.7
```

You should see `Added stdio MCP server actual-budget-mcp`. *stdio* means that
Claude Code starts the program itself and talks to it directly, with no network
address.

## 8. Check the connection

Go to a folder where you already use Claude Code, and run:

```sh
claude mcp get actual-budget-mcp
```

You should see `Status: ✔ Connected`. The server opens your budget as it
starts, so this means that the key and the Sync ID work from Claude Code too.

If it says `Not checked (folder not trusted…)`, run `claude` in that folder
once, accept the folder, leave, and try again.

## 9. Ask

Start Claude Code (a new session, if one was open) and ask:

> Using actual-budget-mcp, what are my account balances?

Claude Code asks your permission to use `list_accounts`. Say yes, and compare
the balances with the ones in Actual. They should be the same.

## If something goes wrong

| you see | what to do |
| --- | --- |
| `budget-not-found` | You copied the Budget ID instead of the Sync ID, or made the key with another budget open. |
| `auth-failed` | Actual refused the key. Make a new one and repeat step 4. |
| `network-failure` | The address in `principals.json` can't be reached from this computer. Open it in a browser, and look for a typo. |
| `encryption-failed` | The budget is encrypted: [add its password](#if-your-budget-is-encrypted). |
| It worked, and stopped after you updated or removed Node | The path of the old Node is in Claude Code's configuration. Run `claude mcp remove actual-budget-mcp --scope user`, then step 7 again. |

[Troubleshooting](../troubleshooting.md#claude-code-over-stdio) has the others,
and how to find the server's log in Claude Code.

## If your budget is encrypted

Only if Actual asks for an encryption password when you open the budget on a new
device. Save that password as you saved the key:

```sh
{
  printf 'Encryption password: '; IFS= read -rs password; echo
  (umask 077; printf '%s' "$password" > "$HOME/actual-budget-mcp-files/config/secrets/user-a-encryption-password")
  unset password
}
```

In `principals.json`, add a line for it under `apiKeyFile`. Mind the comma at
the end of the line above:

```json
      "apiKeyFile": "secrets/user-a-actual-key",
      "encryptionPasswordFile": "secrets/user-a-encryption-password"
```

Then go on with step 6.

## What next

- [What you can ask](../tools.md#what-to-ask), with examples.
- [Let it change your budget](../writes.md), such as adding a transaction. It
  is off until you turn it on.
- [Use more than one budget](../principals.md#several-budgets-for-one-person).
- [Update it, or choose the version](../install.md#from-npm).
- To stop using it, run `claude mcp remove actual-budget-mcp --scope user`,
  [revoke the key in Actual](../actual-key.md#what-to-know-about-the-key), and
  delete the folder `actual-budget-mcp-files`.
