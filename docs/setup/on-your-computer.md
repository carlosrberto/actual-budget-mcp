# On your computer

For AI apps on your computer: Claude Code, Claude Desktop, Codex, the ChatGPT
desktop app, Cursor, VS Code and others. The app starts actual-budget-mcp, a
small program, when it needs it.

**At the end** you can ask your app "What are my account balances?" and get
the answer from your budget. Access is read-only.

**The answers go to the company behind your AI app. Read [Who sees your
budget](../privacy.md) first.**

ChatGPT and claude.ai on the web, and your phone, can't start a program on
your computer. For those, set it up [on a server](README.md).

## What you need

- **An AI app with support for local MCP servers.** *MCP* is how an AI app
  uses other programs, and *local* means the program runs on your computer.
  [Step 6](#6-add-it-to-your-ai-app) lists the apps with instructions here.
  For others, check the app's docs.
- **An Actual server,** version 26.12 or later, with your budget synced to it.
  You need its address, the one you open in the browser.
- **Node 26,** from [nodejs.org](https://nodejs.org/en/download). If you need
  another version too, a version manager installs 26 beside it.
- **macOS or Linux.** Windows is untested.

Your key and settings go in one folder, `~/.config/actual-budget-mcp`.

## 1. Check your Node

Open a terminal. Use it for all the steps.

```sh
node --version
```

You should see a version starting with `v26`. Other versions don't work.

## 2. Make an API key in Actual

The API key gives actual-budget-mcp access to your budget, without your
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

The key goes in a file named `user-a-actual-key`. `user-a` is only a label for
you, used in the next steps too. Leave it as it is.

Copy all of this, paste it in the terminal and press Enter. When it asks for
the key, paste the key and press Enter again. Nothing appears as you paste the
key, on purpose.

```sh
{
  config="$HOME/.config/actual-budget-mcp"
  mkdir -p "$config/secrets"
  chmod 700 "$config" "$config/secrets"
  printf 'Actual API key: '; IFS= read -rs key; echo
  (umask 077; printf '%s' "$key" > "$config/secrets/user-a-actual-key")
  unset key
  wc -c < "$config/secrets/user-a-actual-key"
}
```

You should see `50`, the number of characters in a key. With any other number,
run it again and copy the whole key.

> [!WARNING]
> Anyone with this key can read **and change** your budget. Never paste it in
> a chat with an AI. This file is readable by you only.

## 4. Choose the budget

In Actual, with the same budget open, go to **Settings**, **Advanced**. Under
**Budget file**, copy the **Sync ID**. Don't copy the Budget ID just above it.

This writes `principals.json`, with your budget's address and the location of
its key. Copy all of it, paste it in the terminal and press Enter. It asks for
your Actual server's address, with `https://` or `http://`, and for the Sync
ID. Neither is a secret.

```sh
{
  file="$HOME/.config/actual-budget-mcp/principals.json"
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

If a value is wrong, run it again. The file only points to your key, so the
key itself never ends up in your AI app's configuration.

**Is your budget end-to-end encrypted?** Then it needs
[one more file and one more line](#if-your-budget-is-encrypted).

## 5. Test it

This starts actual-budget-mcp once, by hand. It opens the budget and stops.
The first time takes a while, as `npx`, which comes with Node, downloads it.

```sh
ACTUAL_PRINCIPALS_FILE="$HOME/.config/actual-budget-mcp/principals.json" \
ACTUAL_PRINCIPAL=user-a \
npx -y @carlosrberto/actual-budget-mcp@latest < /dev/null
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
  -e ACTUAL_PRINCIPALS_FILE="$HOME/.config/actual-budget-mcp/principals.json" \
  -e ACTUAL_PRINCIPAL=user-a \
  -- "$bin/npx" -y @carlosrberto/actual-budget-mcp@latest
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
  --env ACTUAL_PRINCIPALS_FILE="$HOME/.config/actual-budget-mcp/principals.json" \
  --env ACTUAL_PRINCIPAL=user-a \
  -- "$bin/npx" -y @carlosrberto/actual-budget-mcp@latest
```

You should see `Added global MCP server 'actual-budget-mcp'`.

Codex waits 10 seconds for a server to start, which may be too short for your
budget. To raise the limit, open the configuration file with `nano
~/.codex/config.toml`. Under the line `[mcp_servers.actual-budget-mcp]`, add
this one, and save (Ctrl+O, Enter, Ctrl+X):

```toml
startup_timeout_sec = 30
```

**To check it,** type `/mcp` in Codex to list the active servers. In the
ChatGPT desktop app, restart the app, and see **Settings**, **MCP servers**.

**No `codex` command?** Write the same in `~/.codex/config.toml`, with the
paths of [the JSON](#the-json-for-the-other-apps), which you print first. The
format is different:

```toml
[mcp_servers.actual-budget-mcp]
command = "/usr/local/bin/npx"
args = ["-y", "@carlosrberto/actual-budget-mcp@latest"]
startup_timeout_sec = 30

[mcp_servers.actual-budget-mcp.env]
PATH = "/usr/local/bin:/usr/bin:/bin"
ACTUAL_PRINCIPALS_FILE = "/home/user/.config/actual-budget-mcp/principals.json"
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
const config = join(require("node:os").homedir(), ".config", "actual-budget-mcp");
console.log(JSON.stringify({ mcpServers: { "actual-budget-mcp": {
  command: join(bin, "npx"),
  args: ["-y", "@carlosrberto/actual-budget-mcp@latest"],
  env: {
    PATH: `${bin}:/usr/bin:/bin`,
    ACTUAL_PRINCIPALS_FILE: join(config, "principals.json"),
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
        "@carlosrberto/actual-budget-mcp@latest"
      ],
      "env": {
        "PATH": "/usr/local/bin:/usr/bin:/bin",
        "ACTUAL_PRINCIPALS_FILE": "/home/user/.config/actual-budget-mcp/principals.json",
        "ACTUAL_PRINCIPAL": "user-a"
      }
    }
  }
}
```

**It contains no secrets,** as the key stays in its own file. It uses full
paths because an app may not find Node the way your terminal does.

Edit the app's file with a plain text editor, such as `nano` in the terminal.
TextEdit may change the quotes, and then the app can't read it. Then add the
JSON:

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

actual-budget-mcp opens your budget at startup, which can take up to 12
seconds. If your app has a startup timeout, set it higher.

## 7. Ask your first question

Start a new chat or session in your app, and ask:

> Using actual-budget-mcp, what are my account balances?

Most apps ask for permission to use `list_accounts`. Say yes, and check that
the balances match Actual.

## If something goes wrong

**First, do [step 5](#5-test-it) again.** If it works, the problem is in the
app's configuration. If it doesn't, look up its `code`:

| you see | what to do |
| --- | --- |
| `budget-not-found` | You copied the Budget ID instead of the Sync ID, or made the key with another budget open. |
| `invalid-connection` | The saved key is incomplete. Repeat step 3, and check that it says `50`. |
| `auth-failed` | Actual refused the key. Make a new one and repeat step 3. |
| `network-failure` | The address in `principals.json` can't be reached from this computer. Open it in a browser, and look for a typo. |
| `encryption-failed` | The budget is encrypted: [add its password](#if-your-budget-is-encrypted). |

**If step 5 works, and the app doesn't connect:**

| you see | what to do |
| --- | --- |
| The app doesn't list the server | Look for a missing comma or brace in its file, and restart the app. |
| It worked, and stopped after you updated or removed Node | The app has the path of the old Node. In Claude Code or Codex, [remove it](#uninstall), then run the command of step 6 again. In another app, print the JSON again, and put it in place of the old entry. |
| `already exists in user config`, in Claude Code | It was added before. [Remove it](#uninstall), then add it again. |
| It gave up waiting | The first start downloads the server, and step 5 does that ahead. Try again. In Codex, see that [the 30 seconds](#codex) are there. |

[Troubleshooting](../troubleshooting.md) has the others.

## If your budget is encrypted

Only if Actual asks for an encryption password when you open the budget on a
new device. Save that password as you saved the key:

```sh
{
  printf 'Encryption password: '; IFS= read -rs password; echo
  (umask 077; printf '%s' "$password" > "$HOME/.config/actual-budget-mcp/secrets/user-a-encryption-password")
  unset password
}
```

Then open the file:

```sh
nano ~/.config/actual-budget-mcp/principals.json
```

Add a line for it under `apiKeyFile`. Mind the comma at the end of the line
above:

```json
      "apiKeyFile": "secrets/user-a-actual-key",
      "encryptionPasswordFile": "secrets/user-a-encryption-password"
```

Save it with Ctrl+O, Enter and Ctrl+X, and go on with step 5.

## Things to avoid

- **Don't expose it through a bridge or a tunnel.** It has no access control,
  so anyone who reaches the tunnel can read your budget. For remote access,
  set it up [on a server](README.md).
- **Don't put your key in a shared configuration.** In Claude Code, `--scope
  project` writes to `.mcp.json`, a file meant to be committed. The steps
  above keep the key out of the configuration.
- **Don't use plain `node` or `npx` in your app's configuration.** They may
  point to a different Node version, and actual-budget-mcp needs Node 26. Use
  the full path and set `PATH`, as in step 6.

## Next steps

- [What you can ask](../examples.md), and [the tools](../tools.md)
- [Allow the MCP to change your budget](../writes.md), such as adding
  transactions
- [Use more than one budget](../principals.md#several-budgets-for-one-user)
- [Update it, or choose a version](../install.md#choosing-a-version)
- [Use it from your phone or the web](README.md), with a server

### Uninstall

- Claude Code: `claude mcp remove actual-budget-mcp --scope user`
- Codex: `codex mcp remove actual-budget-mcp`
- Another app: take the `actual-budget-mcp` part out of its file

If you stop using it for good, also [revoke the key in
Actual](../actual-key.md#keeping-the-key-safe), and delete the folder
`~/.config/actual-budget-mcp`.
