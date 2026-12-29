# Set it up with an AI agent

An AI agent that can run commands on your computer, such as Claude Code, can do
most of the setup. You make the API key in Actual, type the secrets yourself, and
say yes or no. The first part of this page is for you, and the rest is for the
agent.

## What to paste

Start the agent on the machine where the server will run: your own computer if it
is just for you. Then paste this:

```text
Set up actual-budget-mcp, an MCP server for Actual Budget, on this machine.

Read https://actual-budget-mcp.carlosroberto.dev/docs/setup/agent.md first, and
follow it. Ask me what it says to ask before you change anything. Never ask me to
paste an API key, a token or a password here, and never print one or read a file
that holds one: give me the command, and I will run it in my own terminal.
Do one step at a time, and check each before the next.
```

> [!WARNING]
> **Type secrets in another terminal window,** never in the chat. Whatever is in
> the chat goes to the agent's provider. In Claude Code that includes a command
> run with `!`, and what it prints.

Read each command before you allow it, as with anything an agent runs.

---

## For the agent: rules

1. **Never ask for a secret in the chat.** The person types each one in their own
   terminal, with the block that the guide has for it.
2. **Never read or print a secret.** Leave these files alone:
   - every file in `config/secrets/`;
   - `data/tokens.json` and `data/people.sqlite`;
   - `keycloak/keycloak-passwords` and `keycloak/postgres-password`;
   - Claude Code's own configuration, which may have a token or a key.

   To check that one is there, count its characters with `wc -c`. Don't run
   `docker inspect`, or `docker compose config` without `--quiet`: they print the
   passwords.
3. **Follow one guide, in its order.** Its files are complete. Change only what its
   table of what to replace names, and add no setting of your own.
4. **Check each step** against what the guide says you should see. If it differs,
   stop and look it up in [Troubleshooting](../troubleshooting.md).
5. **Ask before you replace** a file or a server that is there already, or run
   anything that deletes.
6. **Leave writes off,** unless the person asks for them in so many words. They let
   an AI app [change the budget](../writes.md).

## Choose the guide

Ask who will use it, and from which app. Take the first row that fits:

| the person's answer | the guide | the mode |
| --- | --- | --- |
| someone else runs the server, and gave them an address | none: [connect the app](README.md) | |
| only them, in Claude Code, on this computer | [just-me.md](just-me.md) | `stdio` |
| ChatGPT, or Claude on a Team or Enterprise plan | [sign-in.md](sign-in.md) | `oidc` |
| claude.ai or the Claude apps, on a personal plan | [sign-in.md](sign-in.md), which has been tried; a token hasn't | `oidc` |
| several people or several computers, all in Claude Code | [tokens.md](tokens.md) | `tokens` |

## Ask for these

None of them is a secret. Ask for all of them at once.

| ask for | for example | in which guide |
| --- | --- | --- |
| the Actual server's address, as this machine reaches it | `https://actual.example.com` | all |
| each budget's Sync ID: in Actual, **Settings**, **Advanced**, **Budget file** | `00000000-0000-0000-0000-000000000000` | all; not for people who enroll on a page |
| whether the budget is end-to-end encrypted | no | all |
| a short name for each person | `user-a` | tokens, sign-in |
| this server's name, in a domain of theirs | `mcp.example.com` | tokens, sign-in |
| the provider's name | `id.example.com` | sign-in |
| whether they have a reverse proxy already | no | tokens, sign-in |
| whether they have a sign-in provider already | no | sign-in |
| whether they will list people, or have them enroll on a page | list | sign-in |
| their time zone | `Europe/Lisbon` | tokens, sign-in |

## Who does each step

**You** is the agent. Give the person the guide's block as it is, and tell them to
run it in another terminal window, in the folder the guide says.

### For just one person

Every step is in [just-me.md](just-me.md).

| step | who | how to know it worked |
| --- | --- | --- |
| 1. Check Node | you | `node --version` starts with `v26` |
| 2. Make an API key | the person, in Actual | they say so. They don't show it to you |
| 3. Save the key | **the person,** in their terminal: it waits for the key | they see `50`. You can check with `wc -c < ~/actual-budget-mcp-files/config/secrets/user-a-actual-key` |
| 4. Write `principals.json` | you | `jq . ~/actual-budget-mcp-files/config/principals.json` prints it |
| the encryption password, if there is one | **the person,** in their terminal | the file isn't empty |
| 5. Open the budget once | you | a line has `"event":"start","outcome":"ok"` |
| 6. Add it to Claude Code | you: no secret is in the command | `Added stdio MCP server actual-budget-mcp` |
| 7. Check the connection | you | `Status: ✔ Connected` |
| 8. Ask | the person, in a **new** session: this one doesn't have the server yet | the balances are the ones in Actual |

### For a token each

Every step is in [tokens.md](tokens.md).

| step | who | how to know it worked |
| --- | --- | --- |
| 1. Make the folder | you | `ls ~/actual-budget-mcp-files` shows `config` and `data` |
| 2. Save the keys | **each person,** in a terminal on this machine | `wc -c` on each file says `50` |
| 3 and 4. Write `config/principals.json` and `compose.yaml` | you | `docker compose config --quiet` prints nothing |
| 5. Make the tokens | **the person,** in their terminal: it prints the token | `docker compose run --rm -T actual-budget-mcp token list` has a line per token, and no token in it |
| 6. Start it | you | `docker compose ps` says `(healthy)` |
| 6. Ask a question on this machine | **the person,** in their terminal: it waits for a token | `200`, and a log line with `"outcome":"ok"` |
| 7. The DNS record and the ports | the person | the name leads to this machine |
| 7. Write `Caddyfile`, and start it | you | `curl https://mcp.example.com/health` says `{"status":"ok"}` |
| 8. Connect Claude Code | **each person,** in a terminal on their computer: it waits for the token | `Status: ✔ Connected` |
| 9. Ask | each person, in a new session | the balances are of their own budget |

### For signing in

Every step is in [sign-in.md](sign-in.md).

| step | who | how to know it worked |
| --- | --- | --- |
| 1. Make the folder | you | `ls ~/actual-budget-mcp-files` shows `config`, `data` and `keycloak` |
| 2. Make Keycloak's passwords | you: the block shows neither | `ls keycloak` shows the two files |
| 3 and 4. Write `people-realm.json` and `compose.yaml` | you | `docker compose config --quiet` prints nothing |
| 5. The DNS records and the ports | the person | both names lead to this machine |
| 5. Write `Caddyfile`, and start both | you | the `curl` answers with Keycloak's `issuer` |
| 6. Make the accounts | you | `Created new user with id` for each |
| 6. Give each a first password | **the person,** in their terminal: it waits for the password | they say so |
| 7A. Save the keys | **each person,** in a terminal on this machine | `wc -c` on each file says `50` |
| 7A. List the ids, write `principals.json` | you | each `oidcIdentity` is the id of that person |
| 7B. Make the sealing key, write the rest | you: the block shows no secret | `44`, and more than `30` |
| 8. Start it | you | `(healthy)`, and `"event":"start","outcome":"ok"` |
| 8. Enroll, if they chose the page | each person, in a browser | **You are connected** |
| 9 and 10. Connect an app, and ask | each person: they sign in, in a browser | the balances are of their own budget |

`kc`, from step 6, is a function of the shell. If each of your commands runs in a new
shell, put its definition in front of every command that uses it.

## When you finish

Tell the person:

- where the files are, and that `config/secrets` holds secrets;
- what you checked, and what is left for them to do;
- that the server only reads;
- that what it answers [goes to their AI provider](../privacy.md);
- with the page of 7B, to keep a copy of `config/secrets/sealing-key` apart from the
  backups.

## Read the docs as text

- [`llms.txt`](https://actual-budget-mcp.carlosroberto.dev/llms.txt) lists every page
  with a line about each.
- **Every page is there as Markdown too:** put `.md` in place of the final `/` of its
  address, as in
  <https://actual-budget-mcp.carlosroberto.dev/docs/setup/just-me.md>.
