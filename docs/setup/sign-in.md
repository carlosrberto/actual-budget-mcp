# Multiple users with sign-in

For users on one server that is always on, each logging in with an account and
a password, in their browser. ChatGPT needs this, and so does Claude on a Team
or Enterprise plan. It works with claude.ai and Claude Code too.

You make the users' accounts, and nobody hands out tokens.

**At the end** you add the server's address to your AI app, sign in, and ask
about your budget, and so do your users about theirs. Each can read their own,
and change nothing.

It is the longest of the setups, as it adds a *provider*: the service where
users have their accounts, and which tells this server who signed in. If every
user has Claude Code, [access tokens](tokens.md) are less to run.

> [!IMPORTANT]
> **You can read and change every budget on the server,** as it holds every
> user's Actual key. Your users have to be fine with that.
> [Privacy](../privacy.md) says what else to tell them.

```mermaid
flowchart TD
    C["a user's AI app<br/>and browser"]
    subgraph machine [your machine]
        P["Caddy<br/>the reverse proxy: HTTPS"]
        K["Keycloak<br/>the provider:<br/>accounts and sign-in"]
        S["actual-budget-mcp"]
    end
    A[(Actual server)]
    C -- "HTTPS" --> P
    P -- "id.example.com" --> K
    P -- "mcp.example.com" --> S
    S -- "with their Actual key" --> A
```

**Any OpenID Connect provider will do.** This guide sets one up as an example,
[Keycloak](https://www.keycloak.org), which is free, runs on your machine, and
has accounts and groups of its own.

**Do you have a provider already?** Read [what
changes](#if-you-have-a-provider-already) first: you skip the steps that set
Keycloak up.

## What you need

- **A machine that is always on,** with Linux and
  [Docker](https://docs.docker.com/engine/install/), its `docker compose`
  command included, and about 1 GB of memory free for Keycloak. Use an account
  of the machine that can run `docker`, and not root.
- **An Actual server,** version 26.12 or later, that this machine can reach,
  with each user's budget.
- **Two names,** in a domain of yours: one for this server, such as
  `mcp.example.com`, and one for the provider, such as `id.example.com`.
- **Both names lead to this machine from the internet,** on ports 80 and 443.
  claude.ai and ChatGPT ask both from their own servers.

**Do you have some of it already?**

- **A reverse proxy:** leave Caddy out. Step 5 says what yours has to do.
- **A provider:** see the next section.

### If you have a provider already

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
| Claude Code | `http://localhost:3118/callback` | if users have it. A public client, with no secret |
| claude.ai and the Claude apps | `https://claude.ai/api/mcp/auth_callback` | if users have them |
| ChatGPT | the one it shows as you [add the server](../clients/chatgpt.md#connect-it) | if users have it |
| the enrollment page | `https://mcp.example.com/enroll/callback` | only for step 7B. A client of its own, whose ID token has the user's groups |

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
| 6 | skip it: your users have accounts. For step 7B, have two groups there: those who may enroll, and those who may stop them |
| 7A | each `oidcIdentity` is the user's `sub`. In most providers it is the ID on the user's page; [how to find it](../auth/oidc.md#whose-budget-is-whose) |
| 7B | use the second block there. Your two groups go in `ACTUAL_ENROLL_ALLOWED` and `ACTUAL_ENROLL_ADMINS`, and your clients' IDs in `connection-details.json` and `ACTUAL_ENROLL_CLIENT_ID` |
| 9 | use your clients' IDs |

### What to replace

These are the invented values in this guide. Put yours wherever they appear:

| in this guide | put |
| --- | --- |
| `mcp.example.com` | the name of this server |
| `id.example.com` | the name of the provider |
| `https://actual.example.com` | your Actual server's address |
| `user-a`, `user-b` | a short name for each user, in lowercase |
| `00000000-…` | each user's Sync ID |
| `1000:1000` | what `echo "$(id -u):$(id -g)"` prints |
| `Etc/UTC` | your time zone, such as `Europe/Lisbon` |

## 1. Make the folder

Everything is in one folder, `actual-budget-mcp-files`, in your home folder.

```sh
files="$HOME/actual-budget-mcp-files"
mkdir -p -m 700 "$files" "$files/config" "$files/config/secrets" "$files/data" "$files/keycloak"
cd "$files"
```

Stay in this folder, and in this terminal, for all the steps. At the end it
has:

```
actual-budget-mcp-files/
├── compose.yaml              what runs
├── Caddyfile                 the reverse proxy
├── config/                   what this server reads
│   ├── principals.json       who the users are, if you list them
│   └── secrets/              Actual keys, a file each
├── data/                     what this server keeps
└── keycloak/
    ├── people-realm.json     Keycloak's first settings
    ├── keycloak-passwords    made by step 2
    └── postgres-password     made by step 2
```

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

> [!WARNING]
> Whoever has the administrator's password can sign in as anyone, and so read
> everyone's budget. You won't have to type it: the commands below take it
> from the file. If this says `cannot overwrite existing file`, the passwords
> are there already. Keep them: the database was made with them.

## 3. Write Keycloak's first settings

Save this as `keycloak/people-realm.json`. A *realm* is Keycloak's word for a
set of users and the apps they sign in to. There is no password or secret in
it.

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

It has three *clients*, the apps that may send users to sign in:

- `claude-code` and `claude`, for users' AI apps. As a user signs in, Keycloak
  gives the app a short-lived token by itself, which nobody sees or copies. It
  is made for this server's address and no other: that is the *audience*.
- `enrollment-page`, for a page you may turn on in step 7. It does nothing
  until then.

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

Two of those settings are new words. The *issuer* is the provider's address,
as it writes it in the tokens it signs: here, Keycloak's name and the realm.
The *public URL* is this server's address, as users give it to their AI app.

## 5. Put HTTPS in front

1. At whoever has your domain's DNS, make a record for each of the two names,
   pointing to this machine's public address.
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

The first start can take a minute or two. Then, from **another** computer:

```sh
curl https://id.example.com/realms/people/.well-known/openid-configuration
```

You should see a long line that starts with
`{"issuer":"https://id.example.com/realms/people"`. If you don't yet, wait,
and try again. `docker compose logs caddy keycloak` says how it goes.

**With a reverse proxy of your own,** send `mcp.example.com` to
`http://127.0.0.1:8080`, and give the `keycloak` service `ports:
["127.0.0.1:8081:8080"]` and send `id.example.com` there. It has to:

- pass on the original `Host`, and `X-Forwarded-For`, `X-Forwarded-Proto` and
  `X-Forwarded-Host`;
- pass each answer on as it comes, without holding it back;
- for `id.example.com`, pass only `/realms/people/`, `/resources/` and
  `/.well-known/`, so that nobody reaches Keycloak's administration from the
  internet;
- be reachable by the server's own container at `https://id.example.com`. Many
  home routers don't let a machine reach itself by its public name. If yours
  doesn't, the log says `provider-unreachable`.

## 6. Make each user's account

These define `kc`, a short name for Keycloak's own command, and sign it in as
the administrator:

```sh
{
  kc() { docker compose exec -T keycloak /opt/keycloak/bin/kcadm.sh "$@" --config /tmp/kcadm.config; }
  docker compose exec -T keycloak sh -c 'KC_CLI_PASSWORD="$KC_BOOTSTRAP_ADMIN_PASSWORD" \
    /opt/keycloak/bin/kcadm.sh config credentials --config /tmp/kcadm.config \
    --server http://localhost:8080 --realm master --user admin'
}
```

You should see `Logging into http://localhost:8080 as user admin of realm
master`. If a later `kc` says that the session expired, run it again.

Make an account for yourself, in both groups, and one for each other user,
in `budgets` alone. `budgets` are the users who may use the page of step 7,
and `admins` those who may stop them there, the *page admins*.

```sh
{
  kc create users -r people -s username=user-a -s enabled=true -s 'groups=["/budgets","/admins"]'
  kc create users -r people -s username=user-b -s enabled=true -s 'groups=["/budgets"]'
}
```

You should see `Created new user with id '…'` for each.

Then give each a first password. It asks for it without showing it:

```sh
docker compose exec keycloak /opt/keycloak/bin/kcadm.sh set-password \
  --config /tmp/kcadm.config -r people --username user-a --temporary
```

Tell each user theirs, privately. It is good for one sign-in: Keycloak then
asks for a new one, and for their name and email address.

## 7. Say which budget is whose

There are two ways. Choose one:

- **[You list the users](#a-you-list-the-users):** simplest for two or
  three. They give you their Actual keys.
- **[They enroll on a page](#b-they-enroll-on-a-page):** each user pastes
  their own key on a page of this server, and picks the budget. You never
  handle a key, and adding a user needs no restart.

### A. You list the users

Each user opens **their own budget** in Actual and makes an API key there:
**Settings**, **General**, **Security**, **API keys**, **Add key** ([in
detail](../actual-key.md#make-an-api-key-as-yourself)). They also copy the
budget's **Sync ID**, in **Settings**, **Advanced**. It is not the Budget ID
above it.

For each user, run this with their name in the first line. When it asks,
paste the key and press Enter. Nothing appears as you paste it: that is on
purpose.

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

This server knows users by the id that Keycloak gives them. This lists each
one's:

```sh
kc get users -r people --fields id,username --format csv --noquotes
```

You should see a line per user, such as
`8f14e45f-ceea-467f-a8d2-1b2c3d4e5f60,user-a`.

Save this as `config/principals.json`, with that id as each one's
`oidcIdentity`. A *principal* is a user the server answers to: anyone who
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

If Actual runs on this same machine without a name of its own, [`serverUrl` is
another](tokens.md#if-actual-runs-on-the-same-machine). If a budget is
end-to-end encrypted, save its password the same way, in
`config/secrets/user-a-encryption-password`, and add
`"encryptionPasswordFile": "secrets/user-a-encryption-password"` to the entry.

Go on to [step 8](#8-start-the-server-and-check-it).

### B. They enroll on a page

The page keeps users' Actual keys in a database, encrypted with a *sealing
key*. Make that key, and save the secret that Keycloak made for the page:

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
> `data`. If it is lost, nobody's key can be opened, and everyone has to
> enroll again. Whoever has both has everyone's budgets.

Save this as `config/connection-details.json`. The page shows it to users who
enrolled, as what to type in their AI app:

```json
[
  { "client": "Claude Code", "label": "Client ID", "value": "claude-code" },
  { "client": "Claude Code", "label": "Callback port", "value": "3118" },
  { "client": "Claude", "label": "Client ID", "value": "claude" }
]
```

In `compose.yaml`, add these under the `environment` of `actual-budget-mcp`,
after `ACTUAL_OIDC_SCOPES`:

```yaml
      # Users enroll themselves, so there is no principals file.
      ACTUAL_PRINCIPALS_FILE: ""
      ACTUAL_ENROLL_DATABASE: /data/people.sqlite
      ACTUAL_ENROLL_KEY_FILE: /config/secrets/sealing-key
      ACTUAL_ENROLL_SERVER_URL: https://actual.example.com
      ACTUAL_ENROLL_CLIENT_ID: enrollment-page
      ACTUAL_ENROLL_CLIENT_SECRET_FILE: /config/secrets/page-client-secret
      # Keycloak's groups: who may enroll, and who may stop them.
      ACTUAL_ENROLL_ALLOWED: budgets
      ACTUAL_ENROLL_ADMINS: admins
      ACTUAL_ENROLL_DETAILS_FILE: /config/connection-details.json
```

If Actual runs on this same machine without a name of its own,
[`ACTUAL_ENROLL_SERVER_URL` is
another](tokens.md#if-actual-runs-on-the-same-machine).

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

Then, from **another** computer:

```sh
curl https://mcp.example.com/.well-known/oauth-protected-resource/mcp
```

You should see this server's address, and Keycloak's in
`authorization_servers`. This is how an AI app learns where to send users to
sign in.

**If you chose the page,** open `https://mcp.example.com/enroll` and sign in.
[Make an API key in Actual](../actual-key.md#make-an-api-key-as-yourself),
with your budget open, paste it on the page, and pick the budget. It should
end with **You are connected**.

## 9. Connect your AI app

**Claude Code.** In a terminal, on your own computer:

```sh
claude mcp add --transport http --scope user \
  --client-id claude-code --callback-port 3118 \
  actual-budget-mcp https://mcp.example.com/mcp
claude mcp login actual-budget-mcp
```

A browser opens at Keycloak. Sign in **as yourself**, and the terminal should
say `Authenticated with "actual-budget-mcp"`. On a machine without a browser,
add `--no-browser` to the last command: it prints the address to open, and
asks for the one you end up at, even though that page doesn't load.

Then, in a folder where you already use Claude Code, `claude mcp get
actual-budget-mcp` should say `Status: ✔ Connected`.

**claude.ai and the Claude apps.** [Add a
connector](../clients/claude.md#signing-in-with-oauth) with the address
`https://mcp.example.com/mcp`, **Your own OAuth client**, and the client ID
`claude`. There is no secret.

**ChatGPT.** It needs a client of its own in Keycloak: [add it](#add-chatgpt).

## 10. Ask

In a new chat or session:

> Using actual-budget-mcp, what are my account balances?

The app asks for permission to use `list_accounts`. The balances should be the
ones Actual shows for **your** budget.

## 11. Invite your users

Give each one their account and its first password, from step 6. With the
page, send them [the message to copy](../enrolling.md#invite-your-users): it
has what they do, in three steps. If you list the users, you saved their key
in step 7, and this is enough:

```text
I run a server that lets an AI app answer questions about your budget.

1. Add https://mcp.example.com/mcp to your AI app. How, and what else it asks for:
   Claude Code: https://actual-budget-mcp.carlosroberto.dev/docs/clients/claude-code/#over-http-signing-in
   claude.ai: https://actual-budget-mcp.carlosroberto.dev/docs/clients/claude/#signing-in-with-oauth
   The client ID is claude-code in Claude Code, and claude in claude.ai.
2. Sign in with the account I gave you.
3. Ask "What are my account balances?", and check that they are yours.

I run the server, so I could read and change your budget. What the app reads also
goes to the company behind it.
```

## If something goes wrong

The log, `docker compose logs actual-budget-mcp`, has a line with a `code` for
each request it refused.

| you see | what to do |
| --- | --- |
| `provider-unreachable` | Keycloak hasn't started yet, or the server can't reach `https://id.example.com`. Wait two minutes after the first start, then try the first `curl` of step 5. |
| `no-token` and nothing after it | Normal as each sign-in starts. If the sign-in fails there, the app can't reach `id.example.com`, or its client ID isn't one of the realm's. |
| `wrong-audience` | The address in `people-realm.json` wasn't exactly `https://mcp.example.com/mcp`, with your name. Correct it as below. |
| `unknown-identity` | The user isn't listed, or hasn't enrolled. If you list them, compare `oidcIdentity` with step 7, and restart the server. |
| `not-allowed`, on the page | They aren't in the group `budgets`. |
| "Invalid parameter: redirect_uri", at Keycloak | The app's own address isn't the one in the realm: for Claude Code, use the port 3118. |
| `network-failure`, `budget-not-found` | The server knows the user, and can't open their budget: [what each means](../troubleshooting.md#when-a-budget-doesnt-open). |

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

## Add ChatGPT

ChatGPT shows its own redirect address as you [add the
server](../clients/chatgpt.md#connect-it), and Keycloak has to know it. Put it
in place of the one here:

```sh
kc create clients -r people -f - <<'JSON'
{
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
}
JSON
```

You should see `Created new client with id '…'`. Its client ID, for ChatGPT,
is `chatgpt`, with no secret.

## What next

- **Add a user:** steps 6 and 7 for them. If you list the users, then
  `docker compose restart actual-budget-mcp`.
- **A user leaves:** [what to do, in
  order](../auth/oidc.md#when-a-user-leaves). On the page, a page admin
  [disables them](../enrolling.md#what-a-page-admin-does).
- **Backups:** `config`, `keycloak`, Docker's volume `keycloak-db` with
  users' accounts and, with the page, [its
  database](../enrolling.md#backing-up).
- **Update it:** [with Docker](../container.md#update-it). With the page, make
  a backup first.
- **Let a user change their budget:** [writes](../writes.md), off until you
  turn them on.
- **How it recognises users,** and every setting: [`oidc`](../auth/oidc.md).
