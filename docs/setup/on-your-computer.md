# Running it locally

This is the easiest way to start: actual-budget-mcp runs on your own computer,
and there is no server to host. Your AI app starts it when needed. It works
with Claude Code, Claude Desktop, Codex, the ChatGPT desktop app, Cursor, VS
Code and others.

**When you finish,** you can ask your app "What are my account balances?" and
get the answer from your budget. Access is read-only.

**The answers go to the company behind your AI app. Read [Who sees your
budget](../privacy.md) first.**

ChatGPT on the web, claude.ai and the Claude app on your phone can't start a
program on your computer. For those, see [When to self-host](README.md).

## What you need

- **macOS or Linux.** Windows is untested.
- **[Homebrew](https://brew.sh),** which brings the Node it needs. Without
  Homebrew, use npm, with **Node 26** from
  [nodejs.org](https://nodejs.org/en/download). If you need another version too,
  a version manager can keep both.
- **An Actual server,** version 26.12 or later, with your budget synced to it.

## 1. Install it

Open a terminal, and run the command for Homebrew or the one for npm. Use the
same one in the rest of this guide.

**Homebrew**

```sh
brew install carlosrberto/tap/actual-budget-mcp
```

**npm**

```sh
node --version
```

With npm there is nothing to install now: only check that the version starts
with `v26`. Other versions don't work.

## 2. Run the setup

**Homebrew**

```sh
actual-budget-mcp setup
```

**npm**

```sh
npx -y @carlosrberto/actual-budget-mcp@latest setup
```

It asks one question at a time, checks each answer, and says what to correct:

1. **Actual's address,** as you open it in your browser.
2. **An API key.** It opens only the budget you make it in. In Actual, open the
   budget you want to ask about. Go to **Settings**, **General** and, under
   **Security**, **API keys**. Choose **Add key**, give it a name such as `AI app
   on my laptop`, and choose **Create key**. Actual shows it once.
3. **The encryption password,** only if your budget is end-to-end encrypted.
4. **Your AI app.** For Claude Code and Codex, it shows the command that adds
   the server, and runs it if you say yes. For the others, it prints some JSON
   and says where to put it: [your app's section](#your-ai-app) has the details.

The key and the password appear as dots. Each is saved in a file that only you
can read, in `~/.config/actual-budget-mcp`. Nothing is saved until your budget
has opened, and Ctrl+C stops it at any question.

> [!WARNING]
> Anyone with this key can read **and change** your budget. Never paste it in
> a chat with an AI.

**No API keys in Actual?** See [the key's own
page](../actual-key.md#make-an-api-key-as-yourself).

## 3. Ask your first question

Start a new chat or session in your app, and ask:

> Using actual-budget-mcp, what are my account balances?

Most apps ask for permission to use `list_accounts`. Say yes, and check that
the balances match Actual.

## Change it later

Run [the setup](#2-run-the-setup) again. It lists the budgets you connected, and can:

- **add a budget,** such as one for a business. Each gets a name, and you use it
  when you ask: "What did the shop spend this month?";
- **change a budget:** its name, its key, its encryption password, Actual's
  address, or whether your AI app [can change it](../writes.md);
- **remove a budget,** with the key it saved;
- **add it to another AI app.**

Then restart your AI app, or start a new session in Claude Code or Codex.

It edits `principals.json`, in the same folder. You can also [edit it
yourself](../principals.md).

## Your AI app

Find your app, to check that the server was added or to see where the JSON
goes:

- [Claude Code](#claude-code)
- [Codex](#codex), and the ChatGPT desktop app
- [Claude Desktop](#claude-desktop)
- [Cursor](#cursor)
- [VS Code](#vs-code), with Copilot
- [Another app](#another-app)

### Claude Code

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
configuration, so the setup adds it to all of them.

Codex waits 10 seconds for a server to start, which may be too short for your
budget. To raise the limit, open the configuration file with `nano
~/.codex/config.toml`. Under the line `[mcp_servers.actual-budget-mcp]`, add
this one, and save (Ctrl+O, Enter, Ctrl+X):

```toml
startup_timeout_sec = 30
```

**To check it,** type `/mcp` in Codex to list the active servers. In the
ChatGPT desktop app, restart it and open **Settings**, **MCP servers**.

**No `codex` command?** The setup prints what to add at the end of
`~/.codex/config.toml`:

**Homebrew**

```toml
[mcp_servers.actual-budget-mcp]
command = "/opt/homebrew/opt/actual-budget-mcp/bin/actual-budget-mcp"
args = []
startup_timeout_sec = 30

[mcp_servers.actual-budget-mcp.env]
ACTUAL_PRINCIPALS_FILE = "/Users/user/.config/actual-budget-mcp/principals.json"
ACTUAL_PRINCIPAL = "user-a"
```

**npm**

```toml
[mcp_servers.actual-budget-mcp]
command = "/usr/local/bin/npx"
args = ["-y", "@carlosrberto/actual-budget-mcp@latest"]
startup_timeout_sec = 30

[mcp_servers.actual-budget-mcp.env]
PATH = "/usr/local/bin:/usr/bin:/bin"
ACTUAL_PRINCIPALS_FILE = "/Users/user/.config/actual-budget-mcp/principals.json"
ACTUAL_PRINCIPAL = "user-a"
```

Its docs: [Model Context Protocol](https://learn.chatgpt.com/docs/extend/mcp).

### The JSON for the other apps

The apps below take the same text, in a file or a form. The setup prints it with
the paths of your computer, like this:

**Homebrew**

```
{
  "mcpServers": {
    "actual-budget-mcp": {
      "command": "/opt/homebrew/opt/actual-budget-mcp/bin/actual-budget-mcp",
      "args": [],
      "env": {
        "ACTUAL_PRINCIPALS_FILE": "/Users/user/.config/actual-budget-mcp/principals.json",
        "ACTUAL_PRINCIPAL": "user-a"
      }
    }
  }
}
```

**npm**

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
        "ACTUAL_PRINCIPALS_FILE": "/Users/user/.config/actual-budget-mcp/principals.json",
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
| is empty, or has only `{}` | replace it with the JSON |
| has other things, but no `mcpServers` | add the part `"mcpServers": { … }` beside them, with a comma between |
| has `mcpServers` already | keep what is there. Add only `"actual-budget-mcp": { … }` inside it, with a comma between. If there is one already, replace it |

### Claude Desktop

1. In the menu bar, open **Claude**, then **Settings…**, then **Developer**,
   and choose **Edit Config**. It opens `claude_desktop_config.json`, which is
   in `~/Library/Application Support/Claude/` on macOS and `~/.config/Claude/`
   on Linux.
2. Put [the JSON](#the-json-for-the-other-apps) in it, as the table above says,
   and save.
3. Quit Claude Desktop completely, and open it again.

**To check it,** choose **+** under the chat box, then **Connectors**:
`actual-budget-mcp` and its tools are there.

Its docs: [Connect to local MCP
servers](https://modelcontextprotocol.io/docs/develop/connect-local-servers),
and [Local MCP servers on Claude
Desktop](https://support.claude.com/en/articles/10949351-getting-started-with-local-mcp-servers-on-claude-desktop).

### Cursor

1. Put the JSON in `~/.cursor/mcp.json`, in your home folder. Make
   the file if it isn't there.
2. Restart Cursor.

**To check it,** open **Customize** in the sidebar, which lists the servers.
The log is in the **Output** panel, under **MCP Logs**.

Its docs: [Model context protocol](https://cursor.com/docs/mcp). The page now
carries the name Grok Build.

### VS Code

This is for Copilot's agent, which has one configuration file for all your
projects.

Put the JSON in `~/.copilot/mcp-config.json`, in your home folder. Make the file
if it isn't there. For VS Code, the JSON has two more lines, `type` and `tools`.

**To check it,** select the Copilot harness in a chat session, run **Chat:
Open Customizations** from the Command Palette, and select **MCP Servers**. In
the server's **…** menu, **Show Output** has the log.

Its docs: [MCP configuration
reference](https://code.visualstudio.com/docs/agents/reference/mcp-configuration).

### Another app

Look in its docs for how to add a local MCP server. Some call it a *stdio*
server. Most accept the JSON. If the app has a form, copy each value from it:
the command, the arguments, and each environment variable.

actual-budget-mcp opens your budget at startup, which can take up to 12
seconds. If your app has a startup timeout, set it higher.

## If something goes wrong

### Test it by hand

If the setup worked and your app doesn't connect, this starts the server as the
app does. It opens your budget once, and stops:

**Homebrew**

```sh
ACTUAL_PRINCIPALS_FILE="$HOME/.config/actual-budget-mcp/principals.json" \
ACTUAL_PRINCIPAL=user-a \
actual-budget-mcp < /dev/null
```

**npm**

```sh
ACTUAL_PRINCIPALS_FILE="$HOME/.config/actual-budget-mcp/principals.json" \
ACTUAL_PRINCIPAL=user-a \
npx -y @carlosrberto/actual-budget-mcp@latest < /dev/null
```

If the last line has `"outcome":"ok"`, the problem is in the app's
configuration. If not, look up its `code`:

| you see | what to do |
| --- | --- |
| `auth-failed` or `budget-not-found` | Actual refuses the key now. Make a new one, [run the setup again](#change-it-later) and change the key. |
| `network-failure` | Actual can't be reached from this computer. If its address has changed, update it with the setup. |
| `encryption-failed` | The budget's encryption changed in Actual. Change the password with the setup. |
| `credential-unreadable` | The key's file is gone. Change the key with the setup. |

**If the test works, and the app doesn't connect:**

| you see | what to do |
| --- | --- |
| The app doesn't list the server | Look for a missing comma or brace in its file, and restart the app. |
| It stopped working after `brew upgrade` | Restart the app: it was still running the old version, which Homebrew removes. If that doesn't help, see [Troubleshooting](../troubleshooting.md#connection-closed-and-nothing-from-the-server). |
| It stopped working after you updated or removed Node, with npm | The app still has the path of the old Node. [Run the setup again](#change-it-later), choose **Add it to an AI app**, and replace the old one. |
| `already exists in user config`, in Claude Code | It was added before. The setup asks whether to replace it. |
| The app gave up waiting | With npm, the first start downloads the server. The test above has done that now, so try again. In Codex, check that [the limit is 30 seconds](#codex). |

[Troubleshooting](../troubleshooting.md) has the others.

## Things to avoid

- **Don't expose it through a bridge or a tunnel.** It has no access control,
  so anyone who reaches the tunnel can read your budget. For remote access,
  set it up [on a server](README.md).
- **Don't put your key in a shared configuration.** In Claude Code, `--scope
  project` writes to `.mcp.json`, a file meant to be committed. The setup
  keeps the key out of the configuration.
- **Don't use plain `actual-budget-mcp`, `node` or `npx` in your app's
  configuration.** An app may not find the first, and the others may be of a
  different Node version, when actual-budget-mcp needs Node 26. Use the full
  path, and for `npx` set `PATH`, as the setup does.

## Next steps

- [What you can ask](../examples.md), and [the tools](../tools.md)
- [Allow the MCP to change your budget](../writes.md), such as adding
  transactions
- [Use more than one budget](#change-it-later)
- [Update it](../install.md), or choose a version
- [Use it on the web or your phone](README.md), by self-hosting it

### Move from npm to Homebrew

1. Install it with Homebrew, and run `actual-budget-mcp setup`. Your budgets are
   there already: both use the same files.
2. Choose **Add it to an AI app**, then your app, and replace the one it has.
3. Restart the app.

### Uninstall

First remove it from your app:

- Claude Code: `claude mcp remove actual-budget-mcp --scope user`
- Codex: `codex mcp remove actual-budget-mcp`
- Another app: remove the `actual-budget-mcp` part from its file

Then, with Homebrew, `brew uninstall actual-budget-mcp`. With npm there is
nothing else to remove.

If you stop using it for good, also [revoke the key in
Actual](../actual-key.md#keeping-the-key-safe), and delete the folder
`~/.config/actual-budget-mcp`.
