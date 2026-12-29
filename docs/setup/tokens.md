# On a server, with access tokens

For Claude Code, from any computer. The server is always on, at an address of
yours.

You create an *access token*, a long random password. Claude Code sends it
with every question, so the server knows whose budget to open. You set it up
for yourself first, and can invite others at the end: each has their own
token, and reaches only their own budget.

**At the end** you ask Claude Code about your budget, from any of your
computers. It can read the budget, and change nothing.

**Another app?** claude.ai on a personal plan [can send an access token
too](../clients/claude.md#with-a-token-on-a-personal-plan), by Anthropic's
docs. ChatGPT, and Claude on a Team or Enterprise plan, can't use one: they
need [the server with sign-in](sign-in.md).

> [!IMPORTANT]
> **If you invite others, you can read and change their budgets,** because the
> server holds their Actual keys. Tell them before they give you one. [Who
> sees your budget](../privacy.md) says what else to tell them.

```mermaid
flowchart TD
    C["Claude Code<br/>on your computers"]
    subgraph machine [your machine]
        P["Caddy<br/>the reverse proxy: HTTPS"]
        S["actual-budget-mcp"]
    end
    A[(Actual server)]
    C -- "HTTPS, with your token" --> P
    P --> S
    S -- "with your Actual key" --> A
```

## What you need

- **A machine that is always on,** with Linux and
  [Docker](https://docs.docker.com/engine/install/). `docker compose version`
  prints a version. Use an account of the machine that can run `docker`, and
  not root.
- **A domain name you own.** The server gets a name in it, such as
  `mcp.example.com`.
- **Ports 80 and 443 of that machine, open to the internet,** so that the name
  leads to it. This guide uses [Caddy](https://caddyserver.com), which gets a
  certificate for the name by itself, and needs them for that.
- **An Actual server,** version 26.12 or later, that this machine can reach.

**Do you have a reverse proxy already,** a program that receives HTTPS and
passes it on? [Use it](#if-you-already-have-a-reverse-proxy), and leave Caddy
out.

### What to replace

These are the invented values in this guide. Put yours wherever they appear:

| in this guide | put |
| --- | --- |
| `mcp.example.com` | the name of this server |
| `https://actual.example.com` | your Actual server's address |
| `00000000-…` | your budget's Sync ID |
| `1000:1000` | what `echo "$(id -u):$(id -g)"` prints |
| `Etc/UTC` | your time zone, such as `Europe/Lisbon` |

Leave `user-a` as it is: it is only a label for you.

## 1. Make the folder

Everything is in one folder, `actual-budget-mcp-files`, in your home folder.

```sh
files="$HOME/actual-budget-mcp-files"
mkdir -p "$files/config/secrets" "$files/data"
chmod 700 "$files" "$files/config" "$files/config/secrets" "$files/data"
cd "$files"
```

Stay in this folder for all the steps. At the end it has:

```
actual-budget-mcp-files/
├── compose.yaml            what runs
├── Caddyfile               the reverse proxy
├── config/
│   ├── principals.json     who the server answers to
│   └── secrets/            Actual keys, a file each
└── data/
    └── tokens.json         made by step 5
```

To write a file here, run `nano` with its name, such as `nano compose.yaml`,
paste the text, and save with Ctrl+O, Enter and Ctrl+X.

## 2. Save your Actual key

In Actual, open **your budget** and make an API key: **Settings**,
**General**, **Security**, **API keys**, **Add key** ([in
detail](../actual-key.md#make-an-api-key-as-yourself)). The key opens that
budget only. Leave it on the screen, as Actual shows it once.

Run this at the server's terminal. When it asks, paste the key and press
Enter. Nothing appears as you paste it: that is on purpose.

```sh
{
  cd "$HOME/actual-budget-mcp-files"
  user=user-a
  printf "%s's Actual API key: " "$user"; IFS= read -rs key; echo
  (umask 077; printf '%s' "$key" > "config/secrets/$user-actual-key")
  unset key
  wc -c < "config/secrets/$user-actual-key"
}
```

You should see `50`, the number of characters in a key.

> [!WARNING]
> The key opens your budget and can change it. Never paste it in an AI chat.

## 3. Say which budget it is

In Actual, with the same budget open, go to **Settings**, **Advanced**. Under
**Budget file**, copy the **Sync ID**. It is not the Budget ID above it.

Save this as `config/principals.json`. A *principal* is a user the server
answers to: anyone who isn't in this file is refused.

```json
{
  "principals": [
    {
      "id": "user-a",
      "serverUrl": "https://actual.example.com",
      "syncId": "00000000-0000-0000-0000-00000000000a",
      "apiKeyFile": "secrets/user-a-actual-key"
    }
  ]
}
```

**Which address goes in `serverUrl`?**

| your Actual has | put |
| --- | --- |
| an `https://` address of its own | that one |
| only a port on this same machine, such as 5006 | `http://host.docker.internal:5006`, and [see that the port is open to it](#if-actual-runs-on-the-same-machine) |

`localhost` and `127.0.0.1` don't work, even on the same machine: in a
container they mean the container itself.

**Is the budget end-to-end encrypted?** Save its password as you saved the
key, in `config/secrets/user-a-encryption-password`, and add
`"encryptionPasswordFile": "secrets/user-a-encryption-password"` to the entry,
with a comma at the end of the line above.

## 4. Write what runs

Save this as `compose.yaml`:

```yaml
services:
  actual-budget-mcp:
    image: ghcr.io/carlosrberto/actual-budget-mcp:0.8
    # You: what `id -u` and `id -g` print.
    user: "1000:1000"
    environment:
      # Whose "today" the answers use.
      TZ: Etc/UTC
      # The name users reach this server by.
      ACTUAL_HTTP_ALLOWED_HOSTS: mcp.example.com
    # Lets it reach an Actual on this same machine. It does no harm otherwise.
    extra_hosts:
      - "host.docker.internal:host-gateway"
    volumes:
      - ./config:/config:ro
      - ./data:/data
    # A copy of a budget is only ever in memory.
    tmpfs: /tmp
    read_only: true
    cap_drop: [ALL]
    security_opt: ["no-new-privileges:true"]
    ports:
      # This machine only. Never "8080:8080": that has no HTTPS.
      - "127.0.0.1:8080:8080"
    restart: unless-stopped

  # Leave this service out if you have a reverse proxy already.
  caddy:
    image: caddy:2
    volumes:
      - ./Caddyfile:/etc/caddy/Caddyfile:ro
      - caddy-data:/data
    ports:
      - "80:80"
      - "443:443"
    restart: unless-stopped

volumes:
  caddy-data:
```

## 5. Create your access token

The server doesn't start without one.

```sh
docker compose run --rm -T actual-budget-mcp token create user-a --name "User A's laptop"
```

You should see a line that starts with `abm_`, which is the token, and then
`Made token … for user-a`. The first time, Docker downloads the image before
that.

> [!WARNING]
> The token is shown only this once, and whoever has it reads your budget.
> Keep it in a password manager until step 8.

A lost token can't be recovered: [revoke
it](#when-someone-leaves-or-loses-a-laptop), and make another. You can have
one for each of your computers, so that one can be revoked alone.

## 6. Start the server and check it

```sh
docker compose up -d actual-budget-mcp
sleep 10
docker compose ps
```

You should see `(healthy)` in the `STATUS` column. If it says `Restarting`,
`docker compose logs actual-budget-mcp` has the reason.

*Healthy* means that the server answers. To check that the budget opens too,
ask a question on this machine, before there is any HTTPS. When it asks, paste
your token:

```sh
{
  cd "$HOME/actual-budget-mcp-files"
  printf 'Your token: '; IFS= read -rs token; echo
  printf 'Authorization: Bearer %s\n' "$token" | curl -s -o /dev/null -w '%{http_code}\n' \
    -H @- -H 'Content-Type: application/json' \
    -H 'Accept: application/json, text/event-stream' \
    -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"list_accounts","arguments":{}}}' \
    http://127.0.0.1:8080/mcp
  unset token
  docker compose logs --no-log-prefix --tail 1 actual-budget-mcp
}
```

You should see `200`, and then a line of the log with `"outcome":"ok"`:

```
200
{"time":"…","level":"info","event":"tool","tool":"list_accounts","outcome":"ok","durationMs":209,"budget":"b-…","principal":"user-a"}
```

`200` only means that the server answered. The log line says whether the
budget opened: if it has `"outcome":"failed"`, look its `code` up
[below](#if-something-goes-wrong). Your balances aren't shown, and the log
never has them.

## 7. Put HTTPS in front

A token sent over plain HTTP can be read on the way. So a *reverse proxy*, a
small program that speaks HTTPS, stands between the internet and this server.

1. At whoever has your domain's DNS, make a record that points
   `mcp.example.com` to this machine's public address: type `A` for an IPv4
   address, `AAAA` for an IPv6 one. Open ports 80 and 443
   to it, in the firewall and in the router.
2. Save this as `Caddyfile`:

   ```caddyfile
   mcp.example.com {
   	reverse_proxy actual-budget-mcp:8080
   }
   ```

3. Start it:

   ```sh
   docker compose up -d
   ```

Check it **from outside your network**: on a phone on mobile data, or a
computer elsewhere, open this address, with your domain name in place of
`mcp.example.com`.

```text
https://mcp.example.com/health
```

You should see `{"status":"ok"}`. From the server itself it can fail even when
all is well, as some home routers don't let a machine reach itself by its
public name. The certificate can take a minute the first time;
`docker compose logs caddy` says how it goes.

## 8. Connect Claude Code

On the computer with Claude Code you need `jq`, a small program that writes
JSON: `brew install jq`, `sudo apt install jq`, or [another
way](https://jqlang.org/download/).

Run this in a terminal, not from inside Claude Code. It asks for the server's
address, `https://mcp.example.com/mcp`, and for your token:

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

Then, in a folder where you already use Claude Code:

```sh
claude mcp get actual-budget-mcp
```

You should see `Status: ✔ Connected`, and the token as `[REDACTED]`.

> [!WARNING]
> Don't use `--scope project` here: it would put your token in a file meant to
> be committed.

## 9. Ask

In a new Claude Code session:

> Using actual-budget-mcp, what are my account balances?

Claude Code asks for permission to use `list_accounts`. The balances should be
the ones Actual shows for your budget. **You are done.**

**To use it from another computer too,** make another token on the server:

```sh
cd "$HOME/actual-budget-mcp-files"
docker compose run --rm -T actual-budget-mcp token create user-a --name "User A's other laptop"
```

Then do [step 8](#8-connect-claude-code) on that computer. Nothing needs a
restart.

## Invite someone

Each person gets a key, an entry and a token of their own. Here it is `user-b`.
Start in the folder:

```sh
cd "$HOME/actual-budget-mcp-files"
```

> [!WARNING]
> **Their key opens their budget and can change it.** The best way to pass it
> on is for them to paste it at the server's terminal themselves. If they
> can't be there, have them send it through a password manager, never by email
> or chat. **Never paste it in an AI chat,** and tell them the same.
>
> **Their token** is as good as a password. Give it to them through a password
> manager, and to nobody else. **Never put it in the message below.**
>
> **Never one token for two users:** the server would take both for the same
> one, and show them the same budget.

1. **Tell them that you could read and change their budget,** as the server
   holds their key, and that what they ask goes to the company behind their AI
   app too.
2. **They make an API key** in Actual, with their own budget open, as in [step
   2 above](#2-save-your-actual-key), and give you the budget's Sync ID. Then,
   at the server's terminal, run that step's block with `user=user-b` in it,
   and they paste the key.
3. **Add their entry** to `config/principals.json`, after yours, with a comma
   between the two. This is the whole file, with both:

   ```json
   {
     "principals": [
       {
         "id": "user-a",
         "serverUrl": "https://actual.example.com",
         "syncId": "00000000-0000-0000-0000-00000000000a",
         "apiKeyFile": "secrets/user-a-actual-key"
       },
       {
         "id": "user-b",
         "serverUrl": "https://actual.example.com",
         "syncId": "00000000-0000-0000-0000-00000000000b",
         "apiKeyFile": "secrets/user-b-actual-key"
       }
     ]
   }
   ```

   Is their budget encrypted? Save its password the same way, in
   `config/secrets/user-b-encryption-password`, and add the line for it to
   their entry, as in [step 3 above](#3-say-which-budget-it-is).
4. **Check that their budget opens.** This opens it once, and stops:

   ```sh
   docker compose run --rm -T --entrypoint env actual-budget-mcp -i \
     ACTUAL_PRINCIPALS_FILE=/config/principals.json ACTUAL_PRINCIPAL=user-b \
     /usr/local/bin/node /app/dist/index.js </dev/null
   ```

   You should see a line with `"event":"start","outcome":"ok"`. If it has
   `"outcome":"failed"`, its `message` says what is wrong, such as the key or
   the Sync ID. The running server isn't touched.
5. **Create their token,** and restart the server, which then reads the new
   entry:

   ```sh
   docker compose run --rm -T actual-budget-mcp token create user-b --name "User B's laptop"
   docker compose restart actual-budget-mcp
   sleep 10
   docker compose ps actual-budget-mcp
   ```

   You should see the token, and then `(healthy)`.
6. **Send them this,** with your address. **Never put the token in it:** that
   goes through the password manager.

   ```text
   You can now ask Claude Code about your budget.

   1. Do this step on your computer:
      https://actual-budget-mcp.carlosroberto.dev/docs/setup/tokens/#8-connect-claude-code
      The address it asks for is https://mcp.example.com/mcp
      I send you the token separately. Treat it as a password.
   2. Ask "What are my account balances?", and check that they are yours.

   I run the server, so I could read and change your budget. What Claude Code reads
   also goes to the company whose model you use.
   ```

## If something goes wrong

| you see | what to do |
| --- | --- |
| `Restarting`, and `ACTUAL_TOKENS_FILE is wrong` in the log | There is no token yet: step 5. |
| `ACTUAL_PRINCIPALS_FILE is wrong. The file could not be read` | `user` in `compose.yaml` isn't you: put what `echo "$(id -u):$(id -g)"` prints. |
| `network-failure` | The container can't reach Actual at `serverUrl`. [Is it on the same machine?](#if-actual-runs-on-the-same-machine) |
| `budget-not-found` | The Budget ID was copied instead of the Sync ID, or the key was made with another budget open. |
| `invalid-connection` | What was saved isn't a whole key. Repeat step 2, and see that it says `50`. |
| `port is already allocated`, or `address already in use` | Something on this machine has that port. For 8080, change the left side in `compose.yaml`, as in `"127.0.0.1:8081:8080"`, and use 8081 in step 6 too. For 80 or 443, you probably have a reverse proxy already: [use it](#if-you-already-have-a-reverse-proxy), and leave Caddy out. |
| `HTTP 401` | The token was mistyped, or revoked. |
| `HTTP 403`, "This Host is not allowed" | `ACTUAL_HTTP_ALLOWED_HOSTS` isn't the name in the address, or your proxy doesn't pass `Host` on. |
| `HTTP 403`, "This server doesn't serve you" | You added a user to `principals.json` after the server started: `docker compose restart actual-budget-mcp`. |

[Troubleshooting](../troubleshooting.md) has the other codes you are likely to
see.

### If Actual runs on the same machine

If it has an `https://` address of its own, use that one, and skip this. If it
only has a port, look at how Actual's own `compose.yaml` publishes it:

| under `ports` | does this server reach it? |
| --- | --- |
| `"5006:5006"` | yes |
| `"127.0.0.1:5006:5006"` | not on Linux: that is for programs on the machine, and not for other containers |

For the second, add a port on Docker's own address, which other machines don't
use. This shows it, after `inet`; it is usually `172.17.0.1`:

```sh
ip -4 addr show docker0
```

In Actual's `compose.yaml`, keep the line there and add one:

```yaml
    ports:
      - "127.0.0.1:5006:5006"
      - "172.17.0.1:5006:5006"
```

Then `docker compose up -d` in Actual's folder. Don't change it to
`"5006:5006"`: that opens it to your whole network, with no HTTPS.

### If you already have a reverse proxy

Leave the `caddy` service and its volume out of `compose.yaml`, and skip the
`Caddyfile`. Send the name to `http://127.0.0.1:8080`, with a certificate.
Your proxy has to pass on the original `Host` and the `Authorization` header,
and pass each answer on as it comes, without holding it back.

If it runs in a container, or on another machine, `127.0.0.1` isn't this one:
see [where the server listens](../auth/tokens.md#let-users-reach-it).

## When someone leaves, or loses a laptop

Start in the folder:

```sh
cd "$HOME/actual-budget-mcp-files"
```

**A lost laptop:** find its token's id in the list, and revoke it. It stops
working at once, and nothing needs a restart:

```sh
docker compose run --rm -T actual-budget-mcp token list
docker compose run --rm -T actual-budget-mcp token revoke the-id
```

**Someone leaves,** here `user-b`. In this order:

1. Revoke each of their tokens, as above. That stops them at once.
2. Take their entry out of `config/principals.json`, and the comma before it.
3. Delete their key, and their encryption password if there is one. Restart the
   server, which has them until then:

   ```sh
   rm -f config/secrets/user-b-actual-key config/secrets/user-b-encryption-password
   ls config/secrets
   docker compose restart actual-budget-mcp
   sleep 10
   docker compose ps actual-budget-mcp
   docker compose run --rm -T actual-budget-mcp token list
   ```

   You should see no file of theirs, `(healthy)`, and no token of theirs. With
   no token at all, or one of a user who isn't in the file, it doesn't start.
4. They [revoke the key in
   Actual](../actual-key.md#what-to-know-about-the-key), since you have had
   it, and take the server out of Claude Code:

   ```sh
   claude mcp remove actual-budget-mcp --scope user
   ```

## What next

- [What you can ask](../tools.md#what-to-ask), with examples.
- [Let it change a budget](../writes.md), yours or another user's. It is off
  until you turn it on.
- [Use more than one budget](../principals.md#several-budgets-for-one-user).
- [Update it](../container.md#update-it).
- [Access tokens: every case](../auth/tokens.md), and how the server knows
  users by them.
