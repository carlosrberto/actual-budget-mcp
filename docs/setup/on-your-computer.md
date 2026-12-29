# On your computer

For you, with an AI app on this computer: Claude Code, Claude Desktop, Codex,
the ChatGPT desktop app, Cursor, VS Code and others. The app starts
actual-budget-mcp, a small program, by itself when it needs it.

**At the end** you can ask your app "What are my account balances?" and it
answers from your budget. It can read the budget and change nothing.

**What it answers goes to the company behind your AI app. Read [Who sees your
budget](../privacy.md) first.**

ChatGPT and claude.ai on the web, and your phone, can't start a program on
your computer. For those, set it up [on a server](README.md).

## What you need

- **An AI app that can use a local MCP server.** *MCP* is how an AI app uses
  other programs, and *local* means that the program runs on your computer.
  [Step 6](#6-add-it-to-your-ai-app) has the apps with instructions here.
  Another will do if its docs say how to add a local MCP server.
- **An Actual server,** version 26.12 or later, with your budget synced to it.
  You need its address, the one you open in the browser.
- **Node 26,** from [nodejs.org](https://nodejs.org/en/download). If you need
  another version too, a version manager installs 26 beside it.
- **macOS or Linux.** Windows is untested.

Everything goes in one folder, `actual-budget-mcp-files`, in your home folder.

## 1. Check your Node

Open a terminal. Use it for all the steps.

```sh
node --version
```

You should see a version that starts with `v26`. actual-budget-mcp doesn't
start on any other.

## 2. Make an API key in Actual

An API key is what lets actual-budget-mcp open your budget, instead of a
password.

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

The key goes in a file named `user-a-actual-key`. Here `user-a` is only a label
for you, and it is in the next steps too: leave it as it is.

Copy all of this, paste it in the terminal and press Enter. When it asks for
the key, paste the key and press Enter again. Nothing appears as you paste the
key: that is on purpose.

```sh
{
  files="$HOME/actual-budget-mcp-files"
  mkdir -p "$files/config/secrets"
  chmod 700 "$files" "$files/config" "$files/config/secrets"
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

This writes `principals.json`, the file that tells actual-budget-mcp which
budget to open, and where its key is. Copy all of it, paste it in the terminal
and press Enter. It asks for your Actual server's address, with `https://` or
`http://`, and for the Sync ID. Neither is a secret.

```sh
{
  file="$HOME/actual-budget-mcp-files/config/principals.json"
  printf "Actual server's address: "; read -r url
  printf 'Sync ID: '; read -r sync
  cat > "$file" <<JSON
{
  "principals": [
    {
      "id": "user-a",
      "serverUrl": "$url",
      "syncId": "$sync",
      "apiKeyFile": "secrets/user-a-actual-key"
    }
  ]
}
JSON
  cat "$file"
}
```

You should see the file it wrote, with your two values:

```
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

If a value is wrong, run it again. The file says where your key is and doesn't
have it, so the key never goes in your AI app's own configuration.

**Is your budget end-to-end encrypted?** Then it needs
[one more file and one more line](#if-your-budget-is-encrypted).

## 5. Check that it opens your budget

This starts actual-budget-mcp once, by hand. It opens the budget and stops.
The first time takes a while, as `npx`, which comes with Node, downloads it.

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

If it says `"outcome":"failed"` or `"level":"error"`, its `message` says what
to correct. [The usual ones](#if-something-goes-wrong) are below.

## 6. Add it to your AI app

Go to yours:

- [Claude Code](#claude-code): one command
- [Codex](#codex), and the ChatGPT desktop app: one command
- [Claude Desktop](#claude-desktop)
- [Cursor](#cursor)
- [VS Code](#vs-code), with Copilot
- [Another app](#another-app)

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

Codex waits 10 seconds for a server to start, which may be too short for your
budget. The command can't change that, so open the file it wrote, with
`nano ~/.codex/config.toml`. Under the line `[mcp_servers.actual-budget-mcp]`,
add this one, and save (Ctrl+O, Enter, Ctrl+X):

```toml
startup_timeout_sec = 30
```

**To check it,** type `/mcp` in Codex: it lists the servers that are active.
In the ChatGPT desktop app, restart the app, and see **Settings**, **MCP
servers**.

**No `codex` command?** Write the same in `~/.codex/config.toml`, with the
paths of [the JSON](#the-json-for-the-other-apps), which you print first. The
format is different:

```toml
[mcp_servers.actual-budget-mcp]
command = "/usr/local/bin/npx"
args = ["-y", "@carlosrberto/actual-budget-mcp@0.8"]
startup_timeout_sec = 30

[mcp_servers.actual-budget-mcp.env]
PATH = "/usr/local/bin:/usr/bin:/bin"
ACTUAL_PRINCIPALS_FILE = "/home/user/actual-budget-mcp-files/config/principals.json"
ACTUAL_PRINCIPAL = "user-a"
```

Its docs: [Model Context Protocol](https://learn.chatgpt.com/docs/extend/mcp).

### The JSON for the other apps

The apps below take the same text, in a file or a form. This prints it, with
the paths of your computer:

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

```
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

Edit the app's file with a plain text editor, such as `nano` in the terminal.
TextEdit may change the quotes, and then the app can't read it. How you put
the text in depends on what the file has:

| the file | what to do |
| --- | --- |
| is empty, or has only `{}` | replace it with the JSON you printed |
| has other things, but no `mcpServers` | add the part `"mcpServers": { … }` beside them, with a comma between |
| has `mcpServers` already | keep what is there. Add only `"actual-budget-mcp": { … }` inside it, with a comma between |

### Claude Desktop

1. In the menu bar, open **Claude**, then **Settings…**, then **Developer**,
   and choose **Edit Config**. It opens `claude_desktop_config.json`, which is
   in `~/Library/Application Support/Claude/` on macOS and `~/.config/Claude/`
   on Linux.
2. Put [the JSON you printed](#the-json-for-the-other-apps) in it, as the
   table above says, and save.
3. Quit Claude Desktop completely, and open it again.

**To check it,** choose **+** under the chat box, then **Connectors**:
`actual-budget-mcp` and its tools are there.

Its docs: [Connect to local MCP
servers](https://modelcontextprotocol.io/docs/develop/connect-local-servers),
and [Local MCP servers on Claude
Desktop](https://support.claude.com/en/articles/10949351-getting-started-with-local-mcp-servers-on-claude-desktop).

### Cursor

1. Put the JSON you printed in `~/.cursor/mcp.json`, in your home folder. Make
   the file if it isn't there.
2. Restart Cursor.

**To check it,** open **Customize** in the sidebar, which lists the servers.
The log is in the **Output** panel, under **MCP Logs**.

Its docs: [Model context protocol](https://cursor.com/docs/mcp). Cursor's docs
are now under the name Grok Build.

### VS Code

This is for Copilot's agent, which has a file of its own for all your projects.

1. Put the JSON you printed in `~/.copilot/mcp-config.json`, in your home
   folder. Make the file if it isn't there.
2. Add two lines above `"command"`, as its docs have them:

   ```json
      "type": "stdio",
      "tools": ["*"],
   ```

**To check it,** select the Copilot harness in a chat session, run **Chat:
Open Customizations** from the Command Palette, and select **MCP Servers**. In
the server's **…** menu, **Show Output** has the log.

Its docs: [MCP configuration
reference](https://code.visualstudio.com/docs/agents/reference/mcp-configuration).

### Another app

Look in its docs for how to add a local MCP server. They may call it *stdio*,
the way the two programs talk. Most take the JSON you printed. If the app has
a form, copy each value from it: the command, the arguments, and each
environment variable.

actual-budget-mcp opens your budget before it answers the app, and gives up
after 12 seconds. If your app has a setting for how long it waits for a server
to start, make it more than that.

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
| `invalid-connection` | What was saved isn't a whole key. Repeat step 3, and see that it says `50`. |
| `auth-failed` | Actual refused the key. Make a new one and repeat step 3. |
| `network-failure` | The address in `principals.json` can't be reached from this computer. Open it in a browser, and look for a typo. |
| `encryption-failed` | The budget is encrypted: [add its password](#if-your-budget-is-encrypted). |

**If step 5 works, and the app doesn't connect:**

| you see | what to do |
| --- | --- |
| The app doesn't list the server | Look for a missing comma or brace in its file, and restart the app. |
| It worked, and stopped after you updated or removed Node | The app has the path of the old Node. In Claude Code or Codex, [remove it](#to-remove-it), then run the command of step 6 again. In another app, print the JSON again, and put it in place of the old entry. |
| `already exists in user config`, in Claude Code | It was added before. [Remove it](#to-remove-it), then add it again. |
| It gave up waiting | The first start downloads the server, and step 5 does that ahead. Try again. In Codex, see that [the 30 seconds](#codex) are there. |

[Troubleshooting](../troubleshooting.md) has the others.

## If your budget is encrypted

Only if Actual asks for an encryption password when you open the budget on a
new device. Save that password as you saved the key:

```sh
{
  printf 'Encryption password: '; IFS= read -rs password; echo
  (umask 077; printf '%s' "$password" > "$HOME/actual-budget-mcp-files/config/secrets/user-a-encryption-password")
  unset password
}
```

Then open the file:

```sh
nano ~/actual-budget-mcp-files/config/principals.json
```

Add a line for it under `apiKeyFile`. Mind the comma at the end of the line
above:

```json
      "apiKeyFile": "secrets/user-a-actual-key",
      "encryptionPasswordFile": "secrets/user-a-encryption-password"
```

Save it with Ctrl+O, Enter and Ctrl+X, and go on with step 5.

## Don't

- **Don't put it behind a bridge or a tunnel to reach it from elsewhere.** It
  has no idea who is on the other side: whoever reaches the bridge is you, and
  reads your budget. To reach it from elsewhere, set it up [on a
  server](README.md).
- **Don't share your app's configuration,** with somebody or in a repository,
  if you put your key in it. In Claude Code, `--scope project` does that: it
  writes the configuration to `.mcp.json` in the folder, a file meant to be
  committed. The steps above keep the key out of it.
- **Don't write `node` or `npx` alone in your app's configuration.** The app
  may start it in a folder where they are another version, and
  actual-budget-mcp refuses to start on any but Node 26. `npx` finds Node
  through `PATH`, so give it that too, as step 6 does.

## What next

- [What you can ask](../tools.md#what-to-ask), with examples.
- [Let it change your budget](../writes.md), such as adding a transaction. It
  is off until you turn it on.
- [Use more than one budget](../principals.md#several-budgets-for-one-user).
- [Update it, or choose the version](../install.md#from-npm).
- [Ask from your phone, or on the web](README.md), which takes a server.

### To remove it

- Claude Code: `claude mcp remove actual-budget-mcp --scope user`
- Codex: `codex mcp remove actual-budget-mcp`
- Another app: take the `actual-budget-mcp` part out of its file

If you stop using it for good, also [revoke the key in
Actual](../actual-key.md#what-to-know-about-the-key), and delete the folder
`actual-budget-mcp-files`.
