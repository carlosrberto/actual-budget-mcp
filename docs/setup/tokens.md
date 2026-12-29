# Multiple users with access tokens

For a family, or a few users who trust you, on one server that is always on.
It also fits a single user with several computers.

You create an *access token* for each user, or for each of their devices. It
is a long random password. Their AI app sends it with every question, so the
server knows whose budget to open.

**At the end** you ask Claude Code about your budget, from any computer, and
so do your users about theirs. Each can read their own, and change nothing.

The steps are for Claude Code. By Anthropic's docs, claude.ai on a personal
plan [can send an access token
too](../clients/claude.md#with-a-token-on-a-personal-plan). ChatGPT, and
Claude on a Team or Enterprise plan, can't use one: there [your users sign
in](sign-in.md) instead.

> [!IMPORTANT]
> **You can read and change every budget on the server,** as it holds every
> user's Actual key. Your users have to be fine with that.
> [Privacy](../privacy.md) says what else to tell them.

```mermaid
flowchart TD
    C["Claude Code<br/>on each user's computer"]
    subgraph machine [your machine]
        P["Caddy<br/>the reverse proxy: HTTPS"]
        S["actual-budget-mcp"]
    end
    A[(Actual server)]
    C -- "HTTPS, with their token" --> P
    P --> S
    S -- "with their Actual key" --> A
```

## What you need

- **A machine that is always on,** with Linux and
  [Docker](https://docs.docker.com/engine/install/), its `docker compose`
  command included. `docker compose version` prints a version.
- **An Actual server,** version 26.12 or later, that this machine can reach.
- **Each user's budget** on that server, or on another one.
- **A name for this server,** such as `mcp.example.com`, in a domain of yours.
- **HTTPS for that name.** This guide uses [Caddy](https://caddyserver.com),
  which gets the certificate by itself. For that, the name must lead to this
  machine from the internet, on ports 80 and 443. **If you have a reverse
  proxy already,** use it: the steps say what to skip.

Use an account of the machine that can run `docker`, and not root.

### What to replace

These are the invented values in this guide. Put yours wherever they appear:

| in this guide | put |
| --- | --- |
| `mcp.example.com` | the name of this server |
| `https://actual.example.com` | your Actual server's address |
| `user-a`, `user-b` | a short name for each user, in lowercase: letters, digits, `.`, `_` and `-` |
| `00000000-…` | each user's Sync ID |
| `1000:1000` | what `echo "$(id -u):$(id -g)"` prints |
| `Etc/UTC` | your time zone, such as `Europe/Lisbon` |

## 1. Make the folder

Everything is in one folder, `actual-budget-mcp-files`, in your home folder.

```sh
files="$HOME/actual-budget-mcp-files"
mkdir -p -m 700 "$files" "$files/config" "$files/config/secrets" "$files/data"
cd "$files"
```

Stay in this folder for all the steps. At the end it has:

```
actual-budget-mcp-files/
├── compose.yaml            what runs
├── Caddyfile               the reverse proxy
├── config/
│   ├── principals.json     who the users are
│   └── secrets/            each user's Actual key, a file each
└── data/
    └── tokens.json         made by step 5
```

## 2. Save each user's Actual key

Each user opens **their own budget** in Actual and makes an API key there:
**Settings**, **General**, **Security**, **API keys**, **Add key** ([in
detail](../actual-key.md#make-an-api-key-as-yourself)). They also copy the
budget's **Sync ID**, in **Settings**, **Advanced**. It is not the Budget ID
above it.

For each user, run this with their name in the first line. When it asks, paste
the key and press Enter. Nothing appears as you paste it: that is on purpose.

```sh
{
  user=user-a
  printf "%s's Actual API key: " "$user"; IFS= read -rs key; echo
  (umask 077; printf '%s' "$key" > "config/secrets/$user-actual-key")
  unset key
  wc -c < "config/secrets/$user-actual-key"
}
```

You should see `50`, the number of characters in a key.

> [!WARNING]
> A key opens its budget and can change it. The best way to pass one on is for
> the user to paste it here themselves. Don't send it by email or chat, and
> never paste it in an AI chat.

## 3. List the users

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

- **Only one user?** Leave one entry, with no comma after its `}`.
- **Does Actual run on this same machine, without a name of its own?**
  `localhost` won't do, as in a container it means the container itself.
  [Use this instead](#if-actual-runs-on-the-same-machine).
- **Is a budget end-to-end encrypted?** Save its password as in step 2, in
  `config/secrets/user-a-encryption-password`, and add
  `"encryptionPasswordFile": "secrets/user-a-encryption-password"` to the
  entry.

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

## 5. Create an access token for each user

```sh
docker compose run --rm -T actual-budget-mcp token create user-a --name "User A's laptop"
```

You should see a line that starts with `abm_`, which is the token, and then
`Made token … for user-a`. The first time, Docker downloads the image before
that.

Do the same for each user. A user with two computers can have two tokens, so
that one can be revoked alone.

> [!WARNING]
> The token is shown only this once, and whoever has it reads that user's
> budget. Give it to them as you would a password, such as through a password
> manager, and to nobody else. **Never one token for two users:** the server
> would take both for the same user.

A lost token can't be recovered. Revoke it, and make another.

## 6. Start the server and check it

```sh
docker compose up -d actual-budget-mcp
sleep 10
docker compose ps
```

You should see `(healthy)` in the `STATUS` column. If it says `Restarting`,
`docker compose logs actual-budget-mcp` has the reason.

*Healthy* means that the server answers. To check that a budget opens too, ask
a question on this machine, before there is any HTTPS. When it asks, paste
user A's token:

```sh
{
  printf "User A's token: "; IFS= read -rs token; echo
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

It doesn't show the balances, and the log never has them. Do it for each
user. If the second line says `"outcome":"failed"`, look its `code` up
[below](#if-something-goes-wrong); the first is `200` even then.

## 7. Put HTTPS in front

A token sent over plain HTTP can be read on the way. So a reverse proxy, a
small server that speaks HTTPS, stands between the internet and this one.

**With Caddy:**

1. At whoever has your domain's DNS, make a record that points
   `mcp.example.com` to this machine's public address. Open ports 80 and 443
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

**With a proxy of your own,** send the name to `http://127.0.0.1:8080`, with a
certificate. It has to pass on the original `Host` and the `Authorization`
header, and pass each answer on as it comes, without holding it back. If it
runs in a container, or on another machine, `127.0.0.1` isn't this one: see
[where the server listens](../auth/tokens.md#let-users-reach-it).

Then, from **another** computer:

```sh
curl https://mcp.example.com/health
```

You should see `{"status":"ok"}`. With Caddy, the certificate can take a
minute the first time; `docker compose logs caddy` says how it goes.

## 8. Connect Claude Code

Do this on your own computer. You need three things: `jq` ([how to install
it](https://jqlang.org/download/)), the address `https://mcp.example.com/mcp`,
and your token. It asks for the last two.

Run it in a terminal, not from inside Claude Code:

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

Then, in a folder where you already use Claude Code:

```sh
claude mcp get actual-budget-mcp
```

You should see `Status: ✔ Connected`, and the token as `[REDACTED]`.

## 9. Ask

In a new Claude Code session:

> Using actual-budget-mcp, what are my account balances?

Claude Code asks for permission to use `list_accounts`. The balances should be
the ones Actual shows for **your** budget.

## 10. Invite your users

Each does step 8 on their own computer, with their own token. Send them this,
with your address:

```text
I run a server that lets Claude Code answer questions about your budget.

1. Do this step, on your computer:
   https://actual-budget-mcp.carlosroberto.dev/docs/setup/tokens/#8-connect-claude-code
   The address it asks for is https://mcp.example.com/mcp
   I send you the token separately. Treat it as a password.
2. Ask Claude Code "What are my account balances?", and check that they are yours.

I run the server, so I could read and change your budget. What Claude Code reads
also goes to Anthropic, or to the company whose model you use.
```

> [!WARNING]
> **Never put the token in that message.** Send it through a password manager,
> or tell it to them in person.

## If something goes wrong

| you see | what to do |
| --- | --- |
| `Restarting`, and `ACTUAL_TOKENS_FILE is wrong` in the log | There is no token yet: step 5. |
| `ACTUAL_PRINCIPALS_FILE is wrong. The file could not be read` | `user` in `compose.yaml` isn't you: put what `echo "$(id -u):$(id -g)"` prints. |
| `network-failure` | The container can't reach Actual at `serverUrl`. [Is it on the same machine?](#if-actual-runs-on-the-same-machine) |
| `budget-not-found` | The Budget ID was copied instead of the Sync ID, or the key was made with another budget open. |
| `HTTP 401` | The token was mistyped, or revoked. |
| `HTTP 403`, "This Host is not allowed" | `ACTUAL_HTTP_ALLOWED_HOSTS` isn't the name in the address, or your proxy doesn't pass `Host` on. |
| `HTTP 403`, "This server doesn't serve you" | You added a user to `principals.json` after the server started: `docker compose restart actual-budget-mcp`. |

[Troubleshooting](../troubleshooting.md) has every code.

### If Actual runs on the same machine

If Actual has an `https://` address of its own, use that one, and skip this.
If it only has a port, such as 5006, add two lines to the `actual-budget-mcp`
service, at the level of `image`:

```yaml
    extra_hosts:
      - "host.docker.internal:host-gateway"
```

Then `serverUrl` is `http://host.docker.internal:5006`. Actual's port has to
be open to Docker's network: one published as `127.0.0.1:5006:5006` isn't, on
Linux.

## What next

- **Add a user:** steps 2, 3 and 5 for them, then
  `docker compose restart actual-budget-mcp`.
- **A user leaves, or loses a laptop:**
  [what to do, in order](../auth/tokens.md#when-a-user-leaves).
- **Update it:** [with Docker](../container.md#update-it).
- **Let a user change their budget:** [writes](../writes.md), off until you
  turn them on.
- **More than one budget for a user:**
  [a list in their entry](../principals.md#several-budgets-for-one-user).
- **Have users sign in instead of holding a token:** [the guide for
  sign-in](sign-in.md).
