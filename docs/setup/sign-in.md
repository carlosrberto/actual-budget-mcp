# On a server, with sign-in

For ChatGPT on the web, claude.ai and the Claude apps, phones included. Claude
Code works too. The server is always on, at an address of yours, and you sign
in to it in the browser.

It is the longest of the setups, as it adds a *sign-in provider*: the service
that has the accounts, and tells this server who signed in. If you only use
Claude Code, [access tokens](tokens.md) are less to run. You set it up for
yourself first, and can invite others at the end: each signs in with their own
account, and reaches only their own budget.

**At the end** you add the server's address to your AI app, sign in, and ask
about your budget. It can read the budget, and change nothing.

> [!IMPORTANT]
> **If you invite others, you can read and change their budgets,** because the
> server holds their Actual keys. Tell them before they give you one. [Who
> sees your budget](../privacy.md) says what else to tell them.

```mermaid
flowchart TD
    C["your AI app<br/>and browser"]
    subgraph machine [your machine]
        P["Caddy<br/>the reverse proxy: HTTPS"]
        K["Keycloak<br/>the sign-in provider"]
        S["actual-budget-mcp"]
    end
    A[(Actual server)]
    C -- "HTTPS" --> P
    P -- "id.example.com" --> K
    P -- "mcp.example.com" --> S
    S -- "with your Actual key" --> A
```

**Any OpenID Connect provider will do.** This guide sets one up as an example,
[Keycloak](https://www.keycloak.org), which is free and runs on your machine.
If you have a provider already, read [what
changes](#if-you-have-a-provider-already) first: you skip the steps that set
Keycloak up.

## What you need

- **A machine that is always on,** with Linux,
  [Docker](https://docs.docker.com/engine/install/), and about 1 GB of memory
  free for Keycloak. `docker compose version` prints a version. Use an account
  of the machine that can run `docker`, and not root.
- **A domain name you own.** You need two names in it: one for this server,
  such as `mcp.example.com`, and one for the sign-in provider, such as
  `id.example.com`.
- **Ports 80 and 443 of that machine, open to the internet,** so that both
  names lead to it. claude.ai and ChatGPT ask both from their own servers.
- **An Actual server,** version 26.12 or later, that this machine can reach.
- **For ChatGPT, an account that can add a server.** Before you start, open
  [ChatGPT Plugins](https://chatgpt.com/plugins), choose the plus button, and
  see that **Add custom MCP server** is there. [Not every plan has
  it](../clients/chatgpt.md#what-chatgpt-supports).

**Do you have a reverse proxy already,** a program that receives HTTPS and
passes it on? [Use it](#if-you-already-have-a-reverse-proxy), and leave Caddy
out.

### What to replace

These are the invented values in this guide. Put yours wherever they appear:

| in this guide | put |
| --- | --- |
| `mcp.example.com` | the name of this server |
| `id.example.com` | the name of the sign-in provider |
| `https://actual.example.com` | your Actual server's address |
| `00000000-…` | your budget's Sync ID |
| `1000:1000` | what `echo "$(id -u):$(id -g)"` prints |
| `Etc/UTC` | your time zone, such as `Europe/Lisbon` |

`user-a` is the name you sign in with. You can leave it, or put another in
lowercase, with letters, digits, `.`, `_` and `-`.

## 1. Make the folder

Everything is in one folder, `actual-budget-mcp-files`, in your home folder.

```sh
files="$HOME/actual-budget-mcp-files"
mkdir -p "$files/config/secrets" "$files/data" "$files/keycloak"
chmod 700 "$files" "$files/config" "$files/config/secrets" "$files/data" "$files/keycloak"
cd "$files"
```

Stay in this folder, and in this terminal, for all the steps. At the end it
has:

```
actual-budget-mcp-files/
├── compose.yaml              what runs
├── Caddyfile                 the reverse proxy
├── config/
│   ├── principals.json       who the server answers to
│   └── secrets/              Actual keys, a file each
├── data/                     what this server keeps
└── keycloak/
    ├── people-realm.json     Keycloak's first settings
    ├── keycloak-passwords    made by step 2
    └── postgres-password     made by step 2
```

To write a file here, run `nano` with its name, such as `nano compose.yaml`,
paste the text, and save with Ctrl+O, Enter and Ctrl+X.

## 2. Make Keycloak's passwords

Keycloak needs one for its database and one for its administrator. This makes
both at random and shows neither:

```sh
(
  umask 077; set -C
  database="$(openssl rand -hex 24)"
  echo "POSTGRES_PASSWORD=$database" > keycloak/postgres-password
  printf 'KC_DB_PASSWORD=%s\nKC_BOOTSTRAP_ADMIN_PASSWORD=%s\n' \
    "$database" "$(openssl rand -hex 24)" > keycloak/keycloak-passwords
)
ls keycloak
```

You should see the two files, `keycloak-passwords` and `postgres-password`.

If it says `cannot overwrite existing file`, the passwords are there already.
Keep them: the database was made with them.

> [!WARNING]
> Whoever has the administrator's password can sign in as anyone, and so read
> everyone's budget. You won't have to type it: the commands below take it
> from the file.

## 3. Write Keycloak's first settings

Save this as `keycloak/people-realm.json`. It names the apps that may send you
to sign in. There is no password or secret in it. **Replace `mcp.example.com`
in it, three times.**

```json
{
  "realm": "people",
  "enabled": true,
  "registrationAllowed": false,
  "bruteForceProtected": true,
  "groups": [
    {
      "name": "budgets"
    },
    {
      "name": "admins"
    }
  ],
  "clients": [
    {
      "clientId": "claude-code",
      "publicClient": true,
      "standardFlowEnabled": true,
      "directAccessGrantsEnabled": false,
      "redirectUris": [
        "http://localhost:3118/callback"
      ],
      "attributes": {
        "pkce.code.challenge.method": "S256"
      },
      "protocolMappers": [
        {
          "name": "for this server",
          "protocol": "openid-connect",
          "protocolMapper": "oidc-audience-mapper",
          "config": {
            "included.custom.audience": "https://mcp.example.com/mcp",
            "access.token.claim": "true",
            "id.token.claim": "false"
          }
        }
      ]
    },
    {
      "clientId": "claude",
      "publicClient": true,
      "standardFlowEnabled": true,
      "directAccessGrantsEnabled": false,
      "redirectUris": [
        "https://claude.ai/api/mcp/auth_callback"
      ],
      "attributes": {
        "pkce.code.challenge.method": "S256"
      },
      "protocolMappers": [
        {
          "name": "for this server",
          "protocol": "openid-connect",
          "protocolMapper": "oidc-audience-mapper",
          "config": {
            "included.custom.audience": "https://mcp.example.com/mcp",
            "access.token.claim": "true",
            "id.token.claim": "false"
          }
        }
      ]
    },
    {
      "clientId": "enrollment-page",
      "publicClient": false,
      "standardFlowEnabled": true,
      "directAccessGrantsEnabled": false,
      "redirectUris": [
        "https://mcp.example.com/enroll/callback"
      ],
      "attributes": {
        "pkce.code.challenge.method": "S256"
      },
      "protocolMappers": [
        {
          "name": "groups",
          "protocol": "openid-connect",
          "protocolMapper": "oidc-group-membership-mapper",
          "config": {
            "claim.name": "groups",
            "full.path": "false",
            "id.token.claim": "true",
            "access.token.claim": "false"
          }
        }
      ]
    }
  ]
}
```

Keycloak runs as another account of the machine, so let it read this file:

```sh
chmod 644 keycloak/people-realm.json
```

Keycloak reads the file **only the first time it starts**. To change a name in
it later, see [below](#if-something-goes-wrong).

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
      # Users sign in at Keycloak, below.
      ACTUAL_AUTH_MODE: oidc
      ACTUAL_OIDC_ISSUER: https://id.example.com/realms/people
      ACTUAL_OIDC_PUBLIC_URL: https://mcp.example.com/mcp
      ACTUAL_OIDC_SCOPES: openid offline_access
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

  keycloak:
    image: quay.io/keycloak/keycloak:26.8.4
    command: start --import-realm
    environment:
      KC_HOSTNAME: https://id.example.com
      KC_HTTP_ENABLED: "true"
      KC_PROXY_HEADERS: xforwarded
      KC_DB: postgres
      KC_DB_URL: jdbc:postgresql://postgres/keycloak
      KC_DB_USERNAME: keycloak
      KC_BOOTSTRAP_ADMIN_USERNAME: admin
    env_file: ./keycloak/keycloak-passwords
    volumes:
      - ./keycloak/people-realm.json:/opt/keycloak/data/import/people-realm.json:ro
    depends_on: [postgres]
    restart: unless-stopped

  postgres:
    image: postgres:18
    environment:
      POSTGRES_DB: keycloak
      POSTGRES_USER: keycloak
    env_file: ./keycloak/postgres-password
    volumes:
      - keycloak-db:/var/lib/postgresql
    restart: unless-stopped

  caddy:
    image: caddy:2
    volumes:
      - ./Caddyfile:/etc/caddy/Caddyfile:ro
      - caddy-data:/data
    ports:
      - "80:80"
      - "443:443"
    networks:
      default:
        # The server reaches Keycloak through Caddy, without leaving this machine.
        aliases: [id.example.com]
    restart: unless-stopped

volumes:
  keycloak-db:
  caddy-data:
```

## 5. Put HTTPS in front

A *reverse proxy*, a small program that speaks HTTPS, stands between the
internet and what runs here.

1. At whoever has your domain's DNS, make a record for each of the two names,
   pointing to this machine's public address: type `A` for an IPv4 address,
   `AAAA` for an IPv6 one.
2. Open ports 80 and 443 to it, in the firewall and in the router.
3. Save this as `Caddyfile`:

```caddyfile
mcp.example.com {
	reverse_proxy actual-budget-mcp:8080
}

id.example.com {
	# What users and their apps need. Keycloak's administration stays inside.
	@people path /realms/people/* /resources/* /.well-known/*
	handle @people {
		reverse_proxy keycloak:8080
	}
	handle {
		respond 404
	}
}
```

Then start Keycloak and Caddy, without this server for now:

```sh
docker compose up -d keycloak caddy
```

The first start can take a minute or two. Check it **from outside your
network**: on a phone on mobile data, or a computer elsewhere, open this
address, with your domain name in place of `id.example.com`.

```text
https://id.example.com/realms/people/.well-known/openid-configuration
```

You should see a long text that has
`"issuer":"https://id.example.com/realms/people"`. If you don't yet, wait, and
try again. From the server itself it can fail even when all is well, as some
home routers don't let a machine reach itself by its public name.
`docker compose logs caddy keycloak` says how it goes.

## 6. Make your account

These define `kc`, a short name for Keycloak's own command, and sign it in as
the administrator:

```sh
{
  cd "$HOME/actual-budget-mcp-files"
  kc() { docker compose exec -T keycloak /opt/keycloak/bin/kcadm.sh "$@" --config /tmp/kcadm.config; }
  docker compose exec -T keycloak sh -c 'KC_CLI_PASSWORD="$KC_BOOTSTRAP_ADMIN_PASSWORD" \
    /opt/keycloak/bin/kcadm.sh config credentials --config /tmp/kcadm.config \
    --server http://localhost:8080 --realm master --user admin'
}
```

You should see `Logging into http://localhost:8080 as user admin of realm
master`. If a later `kc` says that the session expired, run it again.

Make an account for yourself. (The two groups are for [the page where others
add their own key](#let-users-add-their-own-key), if you turn it on one day.)

```sh
kc create users -r people -s username=user-a -s enabled=true -s 'groups=["/budgets","/admins"]'
```

You should see `Created new user with id '…'`.

Then give it a first password. Make one up: you use it once, at your first
sign-in in step 9, and Keycloak then has you choose a new one. The command asks
for it, and shows nothing as you type:

```sh
{
  cd "$HOME/actual-budget-mcp-files"
  docker compose exec keycloak /opt/keycloak/bin/kcadm.sh set-password \
    --config /tmp/kcadm.config -r people --username user-a --temporary
}
```

At that first sign-in, Keycloak also asks for your name and email address.

## 7. Say which budget is yours

In Actual, open **your budget** and make an API key: **Settings**,
**General**, **Security**, **API keys**, **Add key** ([in
detail](../actual-key.md#make-an-api-key-as-yourself)). The key opens that
budget only. Leave it on the screen, as Actual shows it once.

Then, in another tab, copy the budget's **Sync ID** somewhere you can find it:
**Settings**, **Advanced**, under **Budget file**. It is not the Budget ID
above it, and it isn't a secret.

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

This server knows you by the id that Keycloak gave your account. This shows it:

```sh
kc get users -r people --fields id,username --format csv --noquotes
```

You should see a line such as `8f14e45f-ceea-467f-a8d2-1b2c3d4e5f60,user-a`.

Save this as `config/principals.json`, with that id as `oidcIdentity` and your
Sync ID as `syncId`. A *principal* is a user the server answers to: anyone who
isn't in this file is refused.

```json
{
  "principals": [
    {
      "id": "user-a",
      "oidcIdentity": "8f14e45f-ceea-467f-a8d2-1b2c3d4e5f60",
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

## 8. Start the server and check it

```sh
docker compose up -d
sleep 10
docker compose ps actual-budget-mcp
docker compose logs --no-log-prefix --tail 2 actual-budget-mcp
```

You should see `(healthy)` in the `STATUS` column, and a line of the log with
`"event":"start","outcome":"ok"`. A `provider-unreachable` beside it means
that the server can't read Keycloak's address: see
[below](#if-something-goes-wrong).

Then check its address as in step 5, from outside your network:

```text
https://mcp.example.com/.well-known/oauth-protected-resource/mcp
```

You should see this server's address, and Keycloak's in
`authorization_servers`. This is how an AI app learns where to send you to
sign in.

## 9. Connect your AI app

Go to yours: [Claude Code](#claude-code), [claude.ai and the Claude
apps](#claudeai-and-the-claude-apps) or [ChatGPT](#chatgpt).

### Claude Code

In a terminal, on your own computer:

```sh
claude mcp add --transport http --scope user \
  --client-id claude-code --callback-port 3118 \
  actual-budget-mcp https://mcp.example.com/mcp
claude mcp login actual-budget-mcp
```

A browser opens at Keycloak. Sign in **as yourself**, and the terminal should
say `Authenticated with "actual-budget-mcp"`.

**On a machine without a browser,** add `--no-browser` to the last command. It
prints an address. Open it in any browser and sign in. The browser ends on a
page that fails to load: copy that page's address from the address bar, and
paste it in the terminal.

Then, in a folder where you already use Claude Code,
`claude mcp get actual-budget-mcp` should say `Status: ✔ Connected`.

### claude.ai and the Claude apps

[Add a connector](../clients/claude.md#signing-in-with-oauth) with the address
`https://mcp.example.com/mcp`, **Your own OAuth client**, and the client ID
`claude`. There is no secret.

### ChatGPT

1. **In ChatGPT,** [start adding the
   server](../clients/chatgpt.md#connect-it), with the address
   `https://mcp.example.com/mcp` and **OAuth**. It shows a redirect address,
   such as `https://chatgpt.com/connector/oauth/…`. Copy it. It isn't a
   secret.
2. **On the server,** run this with that address in `redirectUris`, and your
   server's name further down. If `kc` isn't found, run the first block of
   step 6 again.

   ```sh
   printf '%s' '{
     "clientId": "chatgpt",
     "publicClient": true,
     "standardFlowEnabled": true,
     "directAccessGrantsEnabled": false,
     "redirectUris": ["https://chatgpt.com/connector/oauth/the-rest-of-it"],
     "attributes": { "pkce.code.challenge.method": "S256" },
     "protocolMappers": [
       {
         "name": "for this server",
         "protocol": "openid-connect",
         "protocolMapper": "oidc-audience-mapper",
         "config": {
           "included.custom.audience": "https://mcp.example.com/mcp",
           "access.token.claim": "true",
           "id.token.claim": "false"
         }
       }
     ]
   }' | kc create clients -r people -f -
   ```

   You should see `Created new client with id '…'`.
3. **Back in ChatGPT,** enter the client ID `chatgpt`, with no secret, finish
   adding it, and sign in as yourself.

## 10. Ask

In a new chat or session:

> Using actual-budget-mcp, what are my account balances?

The app asks for permission to use `list_accounts`. The balances should be the
ones Actual shows for your budget. **You are done.** On another computer, or
in another app, do [step 9](#9-connect-your-ai-app) again.

Last, remove the administrator's session that `kc` left in Keycloak's
container:

```sh
docker compose exec -T keycloak rm -f /tmp/kcadm.config
```

## Invite someone

Each person gets an account, a key and an entry of their own. Here it is
`user-b`. If you invite more than two or three, or don't want to hold their
keys' files, [let them add their own key](#let-users-add-their-own-key)
instead.
Start in the folder:

```sh
cd "$HOME/actual-budget-mcp-files"
```

> [!WARNING]
> **Their key opens their budget and can change it.** The best way to pass it
> on is for them to paste it at the server's terminal themselves. If they
> can't be there, have them send it through a password manager, never by email
> or chat. **Never paste it in an AI chat,** and tell them the same.

1. **Tell them that you could read and change their budget,** as the server
   holds their key, and that what they ask goes to the company behind their AI
   app too.
2. **Make their account.** Run the first block of [step 6
   above](#6-make-your-account) again, then this:

   ```sh
   kc create users -r people -s username=user-b -s enabled=true -s 'groups=["/budgets"]'
   ```

   Give it a first password as in that step, with `--username user-b`, and tell
   them it, privately.
3. **They make an API key** in Actual, with their own budget open, as in [step
   7 above](#7-say-which-budget-is-yours), and give you the budget's Sync ID.
   Then, at the server's terminal, run that step's block with `user=user-b` in
   it, and they paste the key.
4. **Add their entry** to `config/principals.json`, after yours, with a comma
   between the two. `kc get users`, from that step, shows their id. This is the
   whole file, with both:

   ```json
   {
     "principals": [
       {
         "id": "user-a",
         "oidcIdentity": "8f14e45f-ceea-467f-a8d2-1b2c3d4e5f60",
         "serverUrl": "https://actual.example.com",
         "syncId": "00000000-0000-0000-0000-00000000000a",
         "apiKeyFile": "secrets/user-a-actual-key"
       },
       {
         "id": "user-b",
         "oidcIdentity": "c9f0f895-fb98-4b91-99f4-1b2c3d4e5f60",
         "serverUrl": "https://actual.example.com",
         "syncId": "00000000-0000-0000-0000-00000000000b",
         "apiKeyFile": "secrets/user-b-actual-key"
       }
     ]
   }
   ```

   Is their budget encrypted? Save its password the same way, in
   `config/secrets/user-b-encryption-password`, and add the line for it to
   their entry, as in [step 7 above](#7-say-which-budget-is-yours).

   Check that their budget opens. This opens it once, and stops:

   ```sh
   docker compose run --rm -T --entrypoint env actual-budget-mcp -i \
     ACTUAL_PRINCIPALS_FILE=/config/principals.json ACTUAL_PRINCIPAL=user-b \
     /usr/local/bin/node /app/dist/index.js </dev/null
   ```

   You should see a line with `"event":"start","outcome":"ok"`. If it has
   `"outcome":"failed"`, its `message` says what is wrong, such as the key or
   the Sync ID. The running server isn't touched.

   Then restart the server, which reads the new entry:

   ```sh
   docker compose restart actual-budget-mcp
   sleep 10
   docker compose ps actual-budget-mcp
   ```

   You should see `(healthy)`.
5. **Send them this,** with your address:

   ```text
   You can now ask your AI app about your budget.

   1. Add https://mcp.example.com/mcp to your AI app. How, and what else it asks for:
      Claude Code: https://actual-budget-mcp.carlosroberto.dev/docs/setup/sign-in/#claude-code
      claude.ai: https://actual-budget-mcp.carlosroberto.dev/docs/clients/claude/#signing-in-with-oauth
      ChatGPT: https://actual-budget-mcp.carlosroberto.dev/docs/clients/chatgpt/#connect-it
      The client ID is claude-code in Claude Code, claude in claude.ai, and chatgpt in ChatGPT.
   2. Sign in with the account I gave you.
   3. Ask "What are my account balances?", and check that they are yours.

   I run the server, so I could read and change your budget. What the app reads also
   goes to the company behind it.
   ```

   For ChatGPT, they first tell you the redirect address it shows them. If it
   isn't the one you have, Keycloak has to know theirs too: [how to add
   it](#another-redirect-address-for-chatgpt).
6. **Remove the administrator's session** with [the last command of step
   10](#10-ask), whenever you have finished with `kc`.

## Let users add their own key

Instead of steps 3 and 4 above, the people you invite can paste their key on a
page of your server and pick their budget. Nobody hands you a key, and adding
someone needs no restart. You stay in `principals.json`. [The page's own
docs](../enrolling.md) have the rest.

The page keeps the keys in a database, encrypted with a *sealing key*. Make
that key, and save the secret that Keycloak made for the page. `kc` is from
the first block of step 6:

```sh
{
  (umask 077; set -C; docker run --rm ghcr.io/carlosrberto/actual-budget-mcp:0.8 \
    enrollment new-key > config/secrets/sealing-key)
  page="$(kc get clients -r people -q clientId=enrollment-page --fields id --format csv --noquotes)"
  (umask 077; kc get "clients/$page/client-secret" -r people \
    --fields value --format csv --noquotes > config/secrets/page-client-secret)
  wc -c config/secrets/sealing-key config/secrets/page-client-secret
}
```

**With a provider you had already,** this makes the key too, and asks for the
secret of the page's client, which your provider shows you:

```sh
{
  (umask 077; set -C; docker run --rm ghcr.io/carlosrberto/actual-budget-mcp:0.8 \
    enrollment new-key > config/secrets/sealing-key)
  printf "The page's client secret: "; IFS= read -rs secret; echo
  (umask 077; printf '%s' "$secret" > config/secrets/page-client-secret)
  unset secret
  wc -c config/secrets/sealing-key config/secrets/page-client-secret
}
```

You should see `44` for the first file, and more than `30` for the second.
With a provider you had already, the second is the length of its secret.

> [!WARNING]
> Copy `config/secrets/sealing-key` somewhere safe, apart from any backup of
> `data`. If it is lost, nobody's key can be opened, and everyone has to add
> theirs again. Whoever has the sealing key and a copy of `data` has
> everyone's budgets.

Save this as `config/connection-details.json`. The page shows it to your
users, as what to type in their AI app. With ChatGPT, add its line too:

```json
[
  { "client": "Claude Code", "label": "Client ID", "value": "claude-code" },
  { "client": "Claude Code", "label": "Callback port", "value": "3118" },
  { "client": "Claude", "label": "Client ID", "value": "claude" },
  { "client": "ChatGPT", "label": "Client ID", "value": "chatgpt" }
]
```

In `compose.yaml`, add these under the `environment` of `actual-budget-mcp`,
after `ACTUAL_OIDC_SCOPES`:

```yaml
      # The page where users add their own key.
      ACTUAL_ENROLL_DATABASE: /data/people.sqlite
      ACTUAL_ENROLL_KEY_FILE: /config/secrets/sealing-key
      # As serverUrl in principals.json.
      ACTUAL_ENROLL_SERVER_URL: https://actual.example.com
      ACTUAL_ENROLL_CLIENT_ID: enrollment-page
      ACTUAL_ENROLL_CLIENT_SECRET_FILE: /config/secrets/page-client-secret
      # Keycloak's groups: who may use the page, and who may stop them there.
      ACTUAL_ENROLL_ALLOWED: budgets
      ACTUAL_ENROLL_ADMINS: admins
      ACTUAL_ENROLL_DETAILS_FILE: /config/connection-details.json
```

In the `Caddyfile`, have browsers always use HTTPS for this name:

```caddyfile
mcp.example.com {
	header Strict-Transport-Security "max-age=31536000"
	reverse_proxy actual-budget-mcp:8080
}
```

A reverse proxy should also limit how often one address may ask for
`/enroll/callback`, as this server sees only the proxy's address. Caddy can't
by itself: it takes [a
plugin](https://caddyserver.com/docs/modules/http.handlers.rate_limit).
Without a limit, somebody could keep the page busy, and others would be told
to try again in a few seconds.

Then start it with both changes:

```sh
docker compose up -d
docker compose restart caddy
```

Open `https://mcp.example.com/enroll` and sign in. As you are in the group
`admins`, you should see the link **People**, which lists the users.

**To invite someone now,** make their account as in step 2 of [Invite
someone](#invite-someone), and send them [the message for the
page](../enrolling.md#invite-your-users). When you have finished with `kc`, run
[the last command of step 10](#10-ask) again.

## If something goes wrong

The log, `docker compose logs actual-budget-mcp`, has a line with a `code` for
each request it refused.

| you see | what to do |
| --- | --- |
| `provider-unreachable` | Keycloak hasn't started yet, or the server can't reach `https://id.example.com`. Wait two minutes after the first start, then open the address of step 5 again. |
| `no-token` and nothing after it | Normal as each sign-in starts. If the sign-in fails there, the app can't reach `id.example.com`, or its client ID isn't one of the realm's. |
| `wrong-audience` | The address in `people-realm.json` wasn't exactly `https://mcp.example.com/mcp`, with your name. Correct it as below. |
| `unknown-identity` | The user isn't listed, or hasn't added their key on the page. If you list them, compare `oidcIdentity` with step 7, and restart the server. |
| `not-allowed`, on the page | They aren't in the group `budgets`. |
| "Invalid parameter: redirect_uri", at Keycloak | The app's own address isn't the one in the realm. For Claude Code, use the port 3118. For ChatGPT, [add the one it shows](#another-redirect-address-for-chatgpt). |
| `network-failure`, `budget-not-found`, `invalid-connection` | The server knows the user, and can't open their budget: [what each means](../troubleshooting.md#when-a-budget-doesnt-open). |
| `port is already allocated`, or `address already in use` | Something on this machine has that port. For 8080, change the left side in `compose.yaml`, as in `"127.0.0.1:8081:8080"`, and use 8081 in your own proxy, if you have one. For 80 or 443, you probably have a reverse proxy already: [use it](#if-you-already-have-a-reverse-proxy), and leave Caddy out. |

[Troubleshooting](../troubleshooting.md) has the other codes you are likely to
see.

**To correct `people-realm.json`** after the first start, delete the realm and
let Keycloak read the file again. **This deletes everyone's account,** so do
it only while you are setting up:

```sh
{
  kc delete realms/people
  docker compose restart keycloak
}
```

Then go on from step 6. Everyone's id is new.

### Another redirect address for ChatGPT

This puts the addresses that you name in place of those the client `chatgpt`
has, so name them all:

```sh
{
  chatgpt="$(kc get clients -r people -q clientId=chatgpt --fields id --format csv --noquotes)"
  kc update "clients/$chatgpt" -r people \
    -s 'redirectUris=["https://chatgpt.com/connector/oauth/the-first","https://chatgpt.com/connector/oauth/the-second"]'
}
```

Then run [the last command of step 10](#10-ask) again.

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
`Caddyfile`. Send `mcp.example.com` to `http://127.0.0.1:8080`. Give the
`keycloak` service `ports: ["127.0.0.1:8081:8080"]`, and send `id.example.com`
there. It has to:

- pass on the original `Host`, and `X-Forwarded-For`, `X-Forwarded-Proto` and
  `X-Forwarded-Host`;
- pass each answer on as it comes, without holding it back;
- for `id.example.com`, pass only `/realms/people/`, `/resources/` and
  `/.well-known/`, so that nobody reaches Keycloak's administration from the
  internet;
- be reachable by the server's own container at `https://id.example.com`. Many
  home routers don't let a machine reach itself by its public name. If yours
  doesn't, the log says `provider-unreachable`.

## If you have a provider already

It has to be one that this server can use: [what a provider has to
do](../auth/oidc.md#what-the-provider-has-to-do). Most OpenID Connect ones can.

**First, read its discovery document.** It is at its issuer's address,
followed by `/.well-known/openid-configuration`:

```sh
curl https://id.example.com/.well-known/openid-configuration
```

| in the document | what it is for |
| --- | --- |
| `issuer` | the value of `ACTUAL_OIDC_ISSUER`, copied exactly, to the last slash |
| `code_challenge_methods_supported` | has to have `S256` |
| `scopes_supported` | if it has `offline_access`, keep it in `ACTUAL_OIDC_SCOPES`, so that users stay signed in. If not, leave `openid` alone there |

**Then register these clients** at the provider. All use the authorization
code flow with PKCE:

| client | redirect address | needed |
| --- | --- | --- |
| Claude Code | `http://localhost:3118/callback` | if you use it. A public client, with no secret |
| claude.ai and the Claude apps | `https://claude.ai/api/mcp/auth_callback` | if you use them |
| ChatGPT | the one it shows as you [add the server](../clients/chatgpt.md#connect-it) | if you use it |
| the enrollment page | `https://mcp.example.com/enroll/callback` | only to [let users add their own key](#let-users-add-their-own-key). A client of its own, whose ID token has the user's groups |

**Make the access tokens of the AI apps' clients for this server:** their
`aud` has to be `https://mcp.example.com/mcp`, and nothing else's. If your
provider can only put the client's ID there, read [the
audience](../auth/oidc.md#the-audience) first, and set `ACTUAL_OIDC_AUDIENCE`.

**In the steps:**

| step | what changes |
| --- | --- |
| 1 | leave the folder `keycloak` out |
| 2 and 3 | skip them |
| 4 | leave out the services `keycloak` and `postgres`, the volume `keycloak-db`, and the `networks` of `caddy`. Put your issuer in `ACTUAL_OIDC_ISSUER`, and the scopes from above in `ACTUAL_OIDC_SCOPES` |
| 5 | only `mcp.example.com` needs a DNS record and a block in the `Caddyfile`. Start `caddy` alone |
| 6 | skip it: you have an account |
| 7 | `oidcIdentity` is your `sub` at the provider. In most providers it is the ID on the user's page; [how to find it](../auth/oidc.md#whose-budget-is-whose) |
| 9 | use your clients' IDs. For ChatGPT, register the address it shows at your provider |
| Invite someone | make their account at your provider |
| Let users add their own key | use the second block there. Have two groups at the provider, those who may use the page and those who may stop them there, in `ACTUAL_ENROLL_ALLOWED` and `ACTUAL_ENROLL_ADMINS`. Your clients' IDs go in `connection-details.json` and `ACTUAL_ENROLL_CLIENT_ID` |

## When someone leaves

Start in the folder:

```sh
cd "$HOME/actual-budget-mcp-files"
```

Here it is `user-b`. In this order:

1. Take their entry out of `config/principals.json`, and the comma before it.
   Delete their key, and their encryption password if there is one. Restart the
   server, which has them until then:

   ```sh
   rm -f config/secrets/user-b-actual-key config/secrets/user-b-encryption-password
   ls config/secrets
   docker compose restart actual-budget-mcp
   sleep 10
   docker compose ps actual-budget-mcp
   ```

   You should see no file of theirs, and `(healthy)`. From then on they are
   refused. If they added their key on the page, [disable or remove them
   there](../enrolling.md#what-a-page-admin-does) instead, with no restart.
2. Remove their account at Keycloak. Alone it isn't enough: a token that their
   app already has works until it expires. `kc` is from the first block of
   step 6:

   ```sh
   {
     user="$(kc get users -r people -q username=user-b -q exact=true --fields id --format csv --noquotes)"
     kc delete "users/$user" -r people
     kc get users -r people --fields id,username --format csv --noquotes
   }
   ```

   You should see the accounts that are left, without theirs. Then run [the
   last command of step 10](#10-ask) again.
3. They [revoke the key in
   Actual](../actual-key.md#what-to-know-about-the-key), since you have had
   it, and take the server out of their AI app. In Claude Code, that is
   `claude mcp remove actual-budget-mcp --scope user`.

## What next

- [What you can ask](../tools.md#what-to-ask), with examples.
- [Let it change a budget](../writes.md), yours or another user's. It is off
  until you turn it on.
- **Back up** `config`, `keycloak`, and Docker's volume `keycloak-db`, which
  has the accounts. With the page, [its database](../enrolling.md#backing-up)
  too, and **keep the sealing key (`config/secrets/sealing-key`) apart from
  it:** together they are everyone's budgets.
- [Update it](../container.md#update-it). With the page, make a backup first.
- [Sign-in: every case, and any provider](../auth/oidc.md), and how the server
  knows users.
