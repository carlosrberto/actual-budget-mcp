# Single user: an AI app on your computer

For you alone, with an AI app that can run a local MCP server: Claude Code,
Claude Desktop, Codex, Cursor, VS Code and others.
[MCP](https://modelcontextprotocol.io) is the protocol that lets an AI app use
other programs, called *servers*.

**At the end** you can ask your app "What are my account balances?" and it
answers from your budget. It can read the budget and change nothing.

Your app starts this server, a small program, on your computer. The server
fetches your budget from your Actual server each time you ask something. What
it answers goes to the AI provider behind your app: read
[Privacy](../privacy.md) first if you haven't.

**claude.ai on the web and ChatGPT on the web can't run a local server.**
They, and your phone, need one that is always on, at an HTTPS address. The
[setups for multiple users](README.md) give you that, and work for a single
user too.

## What you need

- **An AI app that can run a local MCP server.** [Step
  6](#6-add-it-to-your-ai-app) has those with instructions here. Another will
  do if its docs say how to add a "local" or "stdio" MCP server.
- **An Actual server,** version 26.12 or later, with your budget synced to it.
  You need its address, the one you open in the browser.
- **Node 26.** If you don't have it, get it from
  [nodejs.org](https://nodejs.org/en/download).
- **macOS or Linux.** Windows is untested.

It takes about ten minutes. Everything goes in one folder,
`actual-budget-mcp-files`, in your home folder.

## 1. Check your Node

Open a terminal. Use it for all the steps.

```sh
node --version
```

You should see a version that starts with `v26`. The server doesn't start on
any other.

## 2. Make an API key in Actual

An API key is what lets the server open your budget, instead of a password.

1. In Actual, open **the budget you want to ask about**. The key will open that
   one only.
2. Go to **Settings**, **General**. Under **Security**, find **API keys** and
   choose **Add key**.
3. Name it, for example `AI app on my laptop`. Leave **Allow bank sync
   using shared connections** unchecked. Choose **Create key**.
4. Leave the key on the screen. Actual shows it only once, and the next step
   needs it.

There is no **API keys** there? See
[the key's own page](../actual-key.md#make-an-api-key-as-yourself).

## 3. Save the key in a file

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
> Whoever has this key can read **and change** your budget. Never paste it in a
> chat with an AI. This file is readable by you only.

## 4. Say which budget it is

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

A *principal* is a user of the server. Here there is one, you, called `user-a`.
The file only says where your key is, so the key never goes in your AI app's own
configuration.

**Is your budget end-to-end encrypted?** Then it needs
[one more file and one more line](#if-your-budget-is-encrypted).

## 5. Check that it opens your budget

This starts the server once, by hand. It opens the budget and stops. The first
time takes a while, as `npx`, which comes with Node, downloads the server.

```sh
ACTUAL_PRINCIPALS_FILE="$HOME/actual-budget-mcp-files/config/principals.json" \
ACTUAL_PRINCIPAL=user-a \
npx -y @carlosrberto/actual-budget-mcp@0.8 < /dev/null
```

You should see two lines like these, perhaps with notes from npm around them.
The second has `"outcome":"ok"`:

```
{"time":"…","level":"info","event":"worker","message":"Started a worker.","budget":"b-…","principal":"user-a"}
{"time":"…","level":"info","event":"start","outcome":"ok","durationMs":489,"principal":"user-a"}
```

If it says `"outcome":"failed"` or `"level":"error"`, its `message` says what to
correct. [The usual ones](#if-something-goes-wrong) are below.

## 6. Add it to your AI app

Your app needs to know three things: the program to start, its arguments, and
its settings. This prints them, with the paths of your computer:

```sh
node -e '
const { dirname, join } = require("node:path");
const bin = dirname(process.execPath);
const files = join(require("node:os").homedir(), "actual-budget-mcp-files");
console.log(JSON.stringify({ mcpServers: { "actual-budget-mcp": {
  command: join(bin, "npx"),
  args: ["-y", "@carlosrberto/actual-budget-mcp@0.8"],
  env: {
    PATH: `${bin}:/usr/bin:/bin`,
    ACTUAL_PRINCIPALS_FILE: join(files, "config", "principals.json"),
    ACTUAL_PRINCIPAL: "user-a",
  },
} } }, null, 2));'
```

You should see something like this, with your own folders:

```json
{
  "mcpServers": {
    "actual-budget-mcp": {
      "command": "/usr/local/bin/npx",
      "args": [
        "-y",
        "@carlosrberto/actual-budget-mcp@0.8"
      ],
      "env": {
        "PATH": "/usr/local/bin:/usr/bin:/bin",
        "ACTUAL_PRINCIPALS_FILE": "/home/user/actual-budget-mcp-files/config/principals.json",
        "ACTUAL_PRINCIPAL": "user-a"
      }
    }
  }
}
```

**There is no secret in it,** as the key stays in its own file. The paths are
full ones because an app may not look for Node where your terminal does.

Many apps take this `mcpServers` form as it is. Go to yours:

- [Claude Code](#claude-code): one command
- [Claude Desktop](#claude-desktop)
- [Codex](#codex), and the ChatGPT desktop app: one command
- [Cursor](#cursor)
- [VS Code](#vs-code), with Copilot
- [Another app](#another-app)

> [!NOTE]
> If the app's file has an `mcpServers` already, keep what is there. Add only
> the `"actual-budget-mcp": { … }` part inside it, with a comma between the
> two.

> **What was tried,** on 2026-12-28, with version 0.8.0 of this server on
> macOS: Claude Code 2.1.358; Codex 0.169.0, through its app server; and the
> JSON above, with the MCP SDK's own client. **Not tried yet:** Claude
> Desktop, Cursor and VS Code. Their steps come from their docs, read the same
> day.

### Claude Code

```sh
bin="$(dirname "$(node -p process.execPath)")"
claude mcp add --scope user actual-budget-mcp \
  -e PATH="$bin:/usr/bin:/bin" \
  -e ACTUAL_PRINCIPALS_FILE="$HOME/actual-budget-mcp-files/config/principals.json" \
  -e ACTUAL_PRINCIPAL=user-a \
  -- "$bin/npx" -y @carlosrberto/actual-budget-mcp@0.8
```

You should see `Added stdio MCP server actual-budget-mcp`.

**To check it,** go to a folder where you already use Claude Code, and run:

```sh
claude mcp get actual-budget-mcp
```

You should see `Status: ✔ Connected`. If it says `Not checked (folder not
trusted…)`, run `claude` in that folder once, accept the folder, leave, and try
again.

More about it: [Claude Code](../clients/claude-code.md), and
[its docs](https://code.claude.com/docs/en/mcp).

### Claude Desktop

1. In the menu bar, open **Claude**, then **Settings…**, then **Developer**, and
   choose **Edit Config**. It opens `claude_desktop_config.json`, which is in
   `~/Library/Application Support/Claude/` on macOS and `~/.config/Claude/` on
   Linux.
2. Put the JSON you printed in it, and save.
3. Quit Claude Desktop completely, and open it again.

**To check it,** choose **+** under the chat box, then **Connectors**: the
server and its tools are there. **Settings**, **Developer** shows whether it
is connected.

Its docs: [Connect to local MCP
servers](https://modelcontextprotocol.io/docs/develop/connect-local-servers),
and [Local MCP servers on Claude
Desktop](https://support.claude.com/en/articles/10949351-getting-started-with-local-mcp-servers-on-claude-desktop).

### Codex

The Codex CLI, its IDE extension and the ChatGPT desktop app share one
configuration, so this adds it to all of them:

```sh
bin="$(dirname "$(node -p process.execPath)")"
codex mcp add actual-budget-mcp \
  --env PATH="$bin:/usr/bin:/bin" \
  --env ACTUAL_PRINCIPALS_FILE="$HOME/actual-budget-mcp-files/config/principals.json" \
  --env ACTUAL_PRINCIPAL=user-a \
  -- "$bin/npx" -y @carlosrberto/actual-budget-mcp@0.8
```

You should see `Added global MCP server 'actual-budget-mcp'`.

**To check it,** type `/mcp` in Codex: it lists the servers that are active.

**No `codex` command?** Write the same in `~/.codex/config.toml`, with the
paths from the JSON you printed. The form is another:

```toml
[mcp_servers.actual-budget-mcp]
command = "/usr/local/bin/npx"
args = ["-y", "@carlosrberto/actual-budget-mcp@0.8"]

[mcp_servers.actual-budget-mcp.env]
PATH = "/usr/local/bin:/usr/bin:/bin"
ACTUAL_PRINCIPALS_FILE = "/home/user/actual-budget-mcp-files/config/principals.json"
ACTUAL_PRINCIPAL = "user-a"
```

Codex waits 10 seconds for a server to start. If your budget takes longer to
open, add `startup_timeout_sec = 30` under `[mcp_servers.actual-budget-mcp]`
in that file.

Its docs: [Model Context Protocol](https://learn.chatgpt.com/docs/extend/mcp).

### Cursor

Cursor's docs now call it Grok Build.

1. Put the JSON you printed in `~/.cursor/mcp.json`, in your home folder. Make
   the file if it isn't there.
2. Restart Cursor.

**To check it,** open **Customize** in the sidebar, which lists the servers.
The log is in the **Output** panel, under **MCP Logs**.

Its docs: [Model context protocol](https://cursor.com/docs/mcp).

### VS Code

This is for Copilot's agent, which has a file of its own for all your projects.

1. Put the JSON you printed in `~/.copilot/mcp-config.json`, in your home
   folder. Make the file if it isn't there.
2. Add two lines above `"command"`, as its docs have them:

   ```json
      "type": "stdio",
      "tools": ["*"],
   ```

**To check it,** run **Chat: Open Customizations** from the Command Palette,
and select **MCP Servers**. In the server's **…** menu, **Show Output** has
the log.

Its docs: [MCP configuration
reference](https://code.visualstudio.com/docs/agents/reference/mcp-configuration).

### Another app

Look in its docs for how to add a local, or *stdio*, MCP server. Most take the
JSON you printed. If the app has a form, copy each value from it: the command,
the arguments, and each environment variable.

The server opens your budget before it answers the app, and gives up after 12
seconds. If your app has a setting for how long it waits for a server to
start, make it more than that.

## 7. Ask

Start a new chat or session in your app, and ask:

> Using actual-budget-mcp, what are my account balances?

Most apps ask your permission to use `list_accounts`. Say yes, and compare the
balances with the ones in Actual. They should be the same.

## If something goes wrong

**First, do [step 5](#5-check-that-it-opens-your-budget) again.** If that
works, the key and the file are right, and the problem is in what the app was
told. If it doesn't, its `message` and `code` say why:

| you see | what to do |
| --- | --- |
| `budget-not-found` | You copied the Budget ID instead of the Sync ID, or made the key with another budget open. |
| `auth-failed` | Actual refused the key. Make a new one and repeat step 3. |
| `network-failure` | The address in `principals.json` can't be reached from this computer. Open it in a browser, and look for a typo. |
| `encryption-failed` | The budget is encrypted: [add its password](#if-your-budget-is-encrypted). |

**If step 5 works, and the app doesn't connect:**

| you see | what to do |
| --- | --- |
| The app doesn't list the server | Look for a missing comma or brace in its file, and restart the app. |
| It worked, and stopped after you updated or removed Node | The app has the path of the old Node. Print the JSON of step 6 again, and put it in place of the old one. In Claude Code or Codex, first run `claude mcp remove actual-budget-mcp --scope user`, or `codex mcp remove actual-budget-mcp`. |
| It gave up waiting | The first start downloads the server, and step 5 does that ahead. Try again. In Codex, [give it longer](#codex). |

[Troubleshooting](../troubleshooting.md) has the others.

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

Then go on with step 5.

## What next

- [What you can ask](../tools.md#what-to-ask), with examples.
- [Let it change your budget](../writes.md), such as adding a transaction. It is
  off until you turn it on.
- [Use more than one budget](../principals.md#several-budgets-for-one-user).
- [Update it, or choose the version](../install.md#from-npm).
- To stop using it, remove it from your app, [revoke the key in
  Actual](../actual-key.md#what-to-know-about-the-key), and delete the folder
  `actual-budget-mcp-files`.
