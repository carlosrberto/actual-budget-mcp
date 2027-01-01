# Have an AI agent do it

An AI agent with access to your terminal, such as Claude Code, can do most of
the setup. You create the API key in Actual, type the secrets yourself, and
approve each step. The first part of this page is for you, and the rest is for
the agent.

## Paste this prompt

Start the agent on the machine where you want actual-budget-mcp to run, your
computer or your server. Then paste this:

```text
Set up actual-budget-mcp, an MCP server for Actual Budget, on this machine.

Read https://actual-budget-mcp.carlosroberto.dev/docs/setup/agent.md first, and
follow it. Ask me what it says to ask before you change anything. Never ask me to
paste an API key, a token or a password here, and never print one or read a file
that holds one: give me the command, and I will run it in my own terminal.
Do one step at a time, and check each before the next.
```

> [!WARNING]
> **Type secrets in another terminal window,** never in the chat. Everything
> in the chat goes to the company behind the agent, including commands run
> with `!` in Claude Code and their output.

Read each command before you allow it, as with anything an agent runs.

---

## For the agent: rules

1. **Never ask for a secret in the chat.** The user types each one in their
   own terminal, with the block that the guide has for it.
2. **Never read or print a secret.** Leave these files alone:
   - every file in the `secrets` folder;
   - `data/tokens.json` and `data/people.sqlite`;
   - `keycloak/keycloak-passwords` and `keycloak/postgres-password`;
   - `/tmp/kcadm.config` in Keycloak's container, the administrator's session;
   - Claude Code's own configuration, which may have a token or a key.

   Nor run `enrollment admin-link`: it prints a link that makes whoever opens it
   the admin.

   To check that one is there, count its characters with `wc -c`. Don't run
   `docker inspect`, or `docker compose config` without `--quiet`: they print
   the passwords.
3. **Follow one guide, in its order.** Its files are complete. Change only
   what its table of what to replace names, and add no setting of your own.
4. **Check each step** against what the guide says you should see, and not by
   its exit code alone. If it differs, stop and look it up in
   [Troubleshooting](../troubleshooting.md).
5. **Ask before you replace** a file or a server that is there already, or run
   anything that deletes.
6. **Leave writes off,** unless the user clearly asks for them. They let an AI
   app [change the budget](../writes.md).

## Choose the guide

The *user* below is the one you are talking to, who will run it. Ask where the
AI app they want to use is. Take the first row that fits:

| the answer | the guide |
| --- | --- |
| on this computer: Claude Code, Claude Desktop, Codex, the ChatGPT desktop app, Cursor, VS Code | [Running it locally](on-your-computer.md) |
| ChatGPT on the web, claude.ai or the Claude apps, on any plan | [On a server, with passkeys](passkeys.md), or [with sign-in](sign-in.md) if they want their users to sign in at a provider, such as one they have |
| Claude Code, on several computers | [On a server, with access tokens](tokens.md) |

Set it up for the user alone, through to the first answer. If they want to
invite others, do that after it works, with [Invite and remove
users](../inviting.md).

## Check the requirements

Before you change anything, check these, and tell the user what fails. Some
may stop the whole setup.

| check | how | for |
| --- | --- | --- |
| macOS or Linux; Linux for a server | `uname -s` | all |
| Homebrew, or else Node 26 | `brew --version`, `node --version` | running it locally |
| Docker with compose, without root | `docker compose version`, `docker ps` | a server |
| nothing on ports 80, 443 and 8080 | `ss -ltn`. If something has 80 or 443, ask whether it is a reverse proxy to use | a server |
| about 1 GB of memory free | `free -m` | with sign-in |
| Actual is 26.12 or later | the user sees it in Actual: **Settings**, **General**, **About** | all |
| a domain name they own, and ports 80 and 443 open to this machine from the internet | ask: you can't see that from here | a server |
| their ChatGPT account has **Add custom MCP server** | the user looks, in [ChatGPT Plugins](https://chatgpt.com/plugins), at the plus button | ChatGPT |

## Information to ask for

None of them is a secret. Ask for all of them at once.

| ask for | for example | for |
| --- | --- | --- |
| the Actual server's address, as they open it in a browser | `https://actual.example.com` | all |
| whether Actual runs on this same machine | no | a server. If so, and it has no `https://` address, its address in the files is another: see the table in the step that writes the address |
| the budget's Sync ID: in Actual, **Settings**, **Advanced**, **Budget file** | `00000000-0000-0000-0000-000000000000` | with access tokens |
| whether the budget is end-to-end encrypted | no | with access tokens |
| which app they use | Claude Code | all |
| this server's name, in a domain of theirs | `mcp.example.com` | a server |
| the name they want to sign in with | `user-a` | with sign-in, not with passkeys |
| whether they have a sign-in provider already, and its issuer | no | with sign-in |
| the provider's name, without one | `id.example.com` | with sign-in |
| whether they have a reverse proxy already | no | a server |
| their time zone | `Europe/Lisbon` | a server |

## Who does each step

**You** is the agent. Give the user the guide's block as it is, and tell them
to run it in another terminal window. For a server, each such block starts by
going to the right folder: if one doesn't, tell them to run
`cd ~/actual-budget-mcp-files` first.

### Running it locally

Every step is in [on-your-computer.md](on-your-computer.md).

| step | who | how to know it worked |
| --- | --- | --- |
| 1. Check Node | you | `node --version` starts with `v26` |
| 2. Run the setup | **the user,** in Actual, and in their terminal: it asks questions, and refuses to run without a terminal, so you can't run it. They can add it to their app there too | they see `Opened`, with their budget's name, and `Saved in`. `~/.config/actual-budget-mcp/principals.json` is there: it holds no secret |
| their AI app's file, if the setup printed JSON for it | you, by that app's section: they can give you the JSON, as no secret is in it. Keep what the file has already | the app's own check, in the same section |
| 3. Ask | the user, in a **new** session: this one doesn't have the server yet | the balances are the ones in Actual |

### On a server, with access tokens

Every step is in [tokens.md](tokens.md).

| step | who | how to know it worked |
| --- | --- | --- |
| 1. Make the folder | you | `ls ~/actual-budget-mcp-files` shows `config` and `data` |
| 2. Make an API key, and save it | **the user,** in Actual, and in their terminal | `wc -c` on the file says `50` |
| 3 and 4. Write `config/principals.json` and `compose.yaml` | you | `docker compose config --quiet` prints nothing |
| 5. Create the access token | **the user,** in their terminal: it prints the token | `docker compose run --rm -T actual-budget-mcp token list` has a line for it, and no token in it |
| 6. Start it | you | `docker compose ps` says `(healthy)` |
| 6. Ask a question on this machine | **the user,** in their terminal: it waits for the token | `200`, and a log line with `"outcome":"ok"` |
| 7. The DNS record and the ports | the user | the name leads to this machine |
| 7. Write `Caddyfile`, and start it | you | the user opens `https://mcp.example.com/health` on a phone on mobile data, and sees `{"status":"ok"}`. A `curl` from this machine may fail even when all is well |
| 8. Connect Claude Code | **the user,** in a terminal on their computer: it waits for the token | `Status: ✔ Connected` |
| 9. Ask | the user, in a new session | the balances are the ones in Actual |

### On a server, with passkeys

Every step is in [passkeys.md](passkeys.md).

| step | who | how to know it worked |
| --- | --- | --- |
| 1. Make the folder | you | `ls ~/actual-budget-mcp-files` shows `config` and `data` |
| 2. Make the two keys | you: the block shows neither | `wc -c` says `44` for the sealing key, and over `200` for the other |
| 3. Write `compose.yaml` | you | `docker compose config --quiet` prints nothing |
| 4. The DNS record and the ports | the user | the name leads to this machine |
| 4 and 5. Write `Caddyfile`, and start it | you | `(healthy)`, and `"event":"start","outcome":"ok"`. Then the user opens the address of step 5 on a phone on mobile data. A `curl` from this machine may fail even when all is well |
| 6. Create the passkey | **the user,** in their terminal, as the command prints a link to keep private, and in their browser | the page shows their recovery codes, which they save and don't paste here |
| 7. Connect the budget | **the user,** in Actual and on the page: they paste the key there, never here | the page says **You are connected** |
| 8. Connect an app | the user: they sign in, in a browser | the app says it is connected |
| 9. Ask | the user, in a new chat | the balances are the ones in Actual |

### On a server, with sign-in

Every step is in [sign-in.md](sign-in.md). If they have a provider already,
start with [Use your own sign-in provider](own-provider.md), which says what
changes in each step.

| step | who | how to know it worked |
| --- | --- | --- |
| 1. Make the folder | you | `ls ~/actual-budget-mcp-files` shows `config`, `data` and `keycloak` |
| 2. Make the passwords and the sealing key | you: the blocks show none of them | `ls keycloak` shows the two files, and `wc -c` on the sealing key says `44` |
| 3 and 4. Write `people-realm.json`, `connection-details.json` and `compose.yaml` | you | `docker compose config --quiet` prints nothing |
| 5. The DNS records and the ports | the user | both names lead to this machine |
| 5. Write `Caddyfile`, and start both | you | the user opens the address in that step on a phone on mobile data, and sees Keycloak's `issuer`. A `curl` from this machine may fail even when all is well |
| 6. Make the account | you | `Created new user with id` |
| 6. Give it a first password | **the user,** in their terminal: it waits for the password | they say so. Don't go by the command's exit code |
| 6. Save the page's secret | you: the block shows only its length | a number above `30` |
| 7. Start it | you | `(healthy)`, and `"event":"start","outcome":"ok"`. Then the user opens the address in that step, as in step 5 |
| 8. Connect the budget | **the user,** in Actual and on the page: they paste the key there, never here | the page says **You are connected** |
| 9. Connect Claude Code, or claude.ai | the user: they sign in, in a browser | the app says it is connected |
| 9. Connect ChatGPT | in turns. **The user** starts adding the server in ChatGPT and gives you the redirect address it shows, which isn't a secret; **you** add the client in Keycloak with it; **the user** enters the client ID `chatgpt` and signs in | `Created new client with id`, and then ChatGPT says it is connected |
| 10. Ask | the user, in a new chat | the balances are the ones in Actual |
| 10. Remove the administrator's session | you, last of all | the command prints nothing |

`kc`, from step 6, is a function of the shell. If each of your commands runs
in a new shell, put its definition in front of every command that uses it.

## When you finish

Tell the user:

- where the files are, and that the `secrets` folder holds secrets;
- what you checked, and what is left for them to do;
- that the server only reads;
- that what it answers [goes to the company behind their AI
  app](../privacy.md);
- with passkeys or sign-in, to keep a copy of `config/secrets/sealing-key` apart
  from the backups.

## Read the docs as text

- [`llms.txt`](https://actual-budget-mcp.carlosroberto.dev/llms.txt) lists
  every page with a line about each.
- **Every page it lists is there as Markdown too:** put `.md` in place of the
  final `/` of its address, as in
  <https://actual-budget-mcp.carlosroberto.dev/docs/setup/on-your-computer.md>.
