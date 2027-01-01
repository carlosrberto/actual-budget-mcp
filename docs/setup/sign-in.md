# On a server, with sign-in

For ChatGPT on the web, claude.ai and the Claude apps, phones included. Claude
Code works too. The server runs at an address of your own, and you sign in with
your browser.

This is the longest setup, because it adds a *sign-in provider*, the service
in charge of user accounts. The app signs you in there with OAuth 2.1 and OpenID
Connect (OIDC). **Without a provider, [passkeys](passkeys.md) are simpler,** and
work with the same apps. A server can also [have
both](../auth/oauth.md#add-passkeys-to-a-server-with-a-provider).

This guide sets the server up just for you. You can [invite
others](../inviting.md) once it works.

**When you finish,** you add the server's address to your AI app, sign in, and
ask about your budget. Access is read-only.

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

**There is a second way,** where this server gives the apps its own tokens, and
the provider only signs you in. It starts from the server this guide makes:
[which to use](../auth/oauth.md).

**Any OpenID Connect provider works.** This guide uses
[Keycloak](https://www.keycloak.org) as an example: it is free and runs on
your machine. If you already have a provider, read [Use your own sign-in
provider](own-provider.md) first: it says which steps change.

## What you need

- **An always-on machine** with Linux,
  [Docker](https://docs.docker.com/engine/install/) (including `docker
  compose`), and about 1 GB of free memory for Keycloak. Use an account with
  access to `docker`, not root.
- **A domain name you own.** You need two names in it: one for this server,
  such as `mcp.example.com`, and one for the sign-in provider, such as
  `id.example.com`.
- **Ports 80 and 443 open to the internet** on that machine, for both names.
  claude.ai and ChatGPT connect to both from their own servers.
- **An Actual server,** version 26.12 or later, reachable from this machine.
- **For ChatGPT, an account that can add a server.** Before you start, open
  [ChatGPT Plugins](https://chatgpt.com/plugins), choose the plus button, and
  see that **Add custom MCP server** is there. [Not every plan has
  it](../clients/chatgpt.md#what-chatgpt-supports).

**Already have a reverse proxy?** [Use
it](#if-you-already-have-a-reverse-proxy) instead of Caddy.

### Values to replace

Replace these example values with your own:

| in this guide | replace it with |
| --- | --- |
| `mcp.example.com` | the name of this server |
| `id.example.com` | the name of the sign-in provider |
| `https://actual.example.com` | your Actual server's address |
| `1000:1000` | what `echo "$(id -u):$(id -g)"` prints |
| `Etc/UTC` | your time zone, such as `Europe/Lisbon` |

`user-a` is the name you sign in with. You can keep it, or choose another in
lowercase, with letters, digits, `.`, `_` and `-`.

## 1. Make the folder

Everything is in one folder, `actual-budget-mcp-files`, in your home folder.

```sh
files="$HOME/actual-budget-mcp-files"
mkdir -p "$files/config/secrets" "$files/data" "$files/keycloak"
chmod 700 "$files" "$files/config" "$files/config/secrets" "$files/data" "$files/keycloak"
cd "$files"
```

Stay in this folder, and in this terminal, for all the steps. When you finish,
it contains:

```
actual-budget-mcp-files/
├── compose.yaml                  what runs
├── Caddyfile                     the reverse proxy
├── config/
│   ├── connection-details.json   what to type in each AI app
│   └── secrets/                  made by steps 2 and 6
├── data/                         your Actual key, encrypted
└── keycloak/
    ├── people-realm.json         Keycloak's first settings
    ├── keycloak-passwords        made by step 2
    └── postgres-password         made by step 2
```

To write a file here, run `nano` with its name, such as `nano compose.yaml`,
paste the text, and save with Ctrl+O, Enter and Ctrl+X.

## 2. Make the passwords and the sealing key

Keycloak needs one for its database and one for its administrator. This creates
two random passwords, without showing them:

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
> Anyone with the administrator's password can sign in as any user and read
> their budget. You won't need to type it: the commands below read it from the
> file.

The server keeps your Actual key encrypted, with a *sealing key*. This makes
it:

```sh
(umask 077; set -C; docker run --rm ghcr.io/carlosrberto/actual-budget-mcp:0.10 \
  enrollment new-key > config/secrets/sealing-key)
wc -c < config/secrets/sealing-key
```

You should see `44`.

If either block says `cannot overwrite existing file`, you ran it before. Keep
the files it made.

> [!WARNING]
> **Copy `config/secrets/sealing-key` somewhere safe,** apart from any backup of
> `data`. Without it, the saved Actual keys can't be opened, and have to be
> added again. Anyone with both can open your budget.

## 3. Write Keycloak's first settings

Save this as `keycloak/people-realm.json`. It lists the apps allowed to use
the sign-in. It contains no passwords or secrets. **Replace `mcp.example.com`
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

Keycloak runs under a different account, so let it read this file:

```sh
chmod 644 keycloak/people-realm.json
```

Keycloak reads the file **only the first time it starts**. To change a name in
it later, see [below](#if-something-goes-wrong).

## 4. Write the server's files

First, `config/connection-details.json`. The server has a page where you add
your budget, and the page shows these when you connect your AI app. Save it as
it is:

```json
[
  { "client": "Claude Code", "label": "Client ID", "value": "claude-code" },
  { "client": "Claude Code", "label": "Callback port", "value": "3118" },
  { "client": "Claude", "label": "Client ID", "value": "claude" },
  { "client": "ChatGPT", "label": "Client ID", "value": "chatgpt" }
]
```

Then `compose.yaml`, with your own values in it:

```yaml
services:
  actual-budget-mcp:
    image: ghcr.io/carlosrberto/actual-budget-mcp:0.10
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
      ACTUAL_PUBLIC_URL: https://mcp.example.com/mcp
      ACTUAL_OIDC_SCOPES: openid offline_access
      # The page where users add their budgets: /enroll.
      ACTUAL_ENROLL_SERVER_URL: https://actual.example.com
      ACTUAL_ENROLL_DATABASE: /data/people.sqlite
      ACTUAL_ENROLL_KEY_FILE: /config/secrets/sealing-key
      ACTUAL_ENROLL_CLIENT_ID: enrollment-page
      ACTUAL_ENROLL_CLIENT_SECRET_FILE: /config/secrets/page-client-secret
      ACTUAL_ENROLL_DETAILS_FILE: /config/connection-details.json
      # Keycloak's groups: who may use the page, and who manages the users.
      ACTUAL_ENROLL_ALLOWED: budgets
      ACTUAL_ENROLL_ADMINS: admins
      # Users come from the page, not from a file.
      ACTUAL_PRINCIPALS_FILE: ""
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

**Which address goes in `ACTUAL_ENROLL_SERVER_URL`?**

| your Actual has | put |
| --- | --- |
| an `https://` address of its own | that one |
| only a port on this same machine, such as 5006 | `http://host.docker.internal:5006`, and [see that the port is open to it](#if-actual-runs-on-the-same-machine) |

`localhost` and `127.0.0.1` don't work, even on the same machine: in a
container they mean the container itself.

## 5. Set up HTTPS

A *reverse proxy* adds HTTPS in front of both services.

1. At your domain's DNS provider, add a record for each of the two names,
   pointing to this machine's public address: type `A` for an IPv4 address,
   `AAAA` for an IPv6 one.
2. Open ports 80 and 443 to it, in the firewall and in the router.
3. Save this as `Caddyfile`:

```caddyfile
mcp.example.com {
	header Strict-Transport-Security "max-age=31536000"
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

You should see a long text containing
`"issuer":"https://id.example.com/realms/people"`. If you don't yet, wait, and
try again. The same check can fail from the server itself, as some home routers
don't let a machine reach its own public name. To follow the start, use `docker
compose logs caddy keycloak`.

## 6. Make your account

This block defines `kc`, a short name for Keycloak's own command, and signs it
in as the administrator:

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

Make an account for yourself. The group `budgets` lets you add a budget, and
`admins` lets you manage users and allow changes:

```sh
kc create users -r people -s username=user-a -s enabled=true -s 'groups=["/budgets","/admins"]'
```

You should see `Created new user with id '…'`.

Then give it a first password. Make one up: you use it once, at your first
sign-in in step 8, and Keycloak then has you choose a new one. The command asks
for it, and shows nothing as you type:

```sh
{
  cd "$HOME/actual-budget-mcp-files"
  docker compose exec keycloak /opt/keycloak/bin/kcadm.sh set-password \
    --config /tmp/kcadm.config -r people --username user-a --temporary
}
```

At that first sign-in, Keycloak also asks for your name and email address.

Last, save the secret that Keycloak made for the server's page:

```sh
{
  page="$(kc get clients -r people -q clientId=enrollment-page --fields id --format csv --noquotes)"
  (umask 077; kc get "clients/$page/client-secret" -r people \
    --fields value --format csv --noquotes > config/secrets/page-client-secret)
  wc -c < config/secrets/page-client-secret
}
```

You should see a number above `30`.

## 7. Start the server and check it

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

## 8. Connect your budget

You paste a key from Actual on the server's own page. After you sign in, it looks
like this:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../images/first-budget-dark.png">
  <img alt="The page Connect your budget, at its first step, API key: a field for the key, and the button Check the key" src="../images/first-budget-light.png">
</picture>

1. **In Actual,** open your budget and make an API key: **Settings**,
   **General**, **Security**, **API keys**, **Add key** ([in
   detail](../actual-key.md#make-an-api-key-as-yourself)). Copy it: Actual
   shows it once.
2. **Open `https://mcp.example.com/enroll`** and choose **Sign in**. At Keycloak,
   sign in as `user-a`, with the password from step 6. It then has you choose a
   new one.
3. **Paste the key** under **API key**, and choose **Check the key**.
4. **Pick your budget.** If it is end-to-end encrypted, type its encryption
   password first. Choose **Use this budget**. The server opens it once, to
   check that it works.

You should see **You are connected**, and more in the menu: **Budgets**, **Add a
budget**, **Connect an app** and **Users**. [The enrollment
page](../enrolling.md#the-menu) says what each is for.

> [!WARNING]
> The key opens your budget and can change it. Paste it only on this page, never
> in an AI chat.

## 9. Connect an app

**Connect an app,** in the page's menu, has the address and the client IDs to
copy:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../images/connect-an-app-dark.png">
  <img alt="The page Connect an app: the address of the server, and a client ID for each AI app, each with a button to copy it" src="../images/connect-an-app-light.png">
</picture>

Go to your app: [Claude Code](#claude-code), [claude.ai and the Claude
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

## 10. Ask your first question

In a new chat or session:

> Using actual-budget-mcp, what are my account balances?

The app asks for permission to use `list_accounts`. The balances should be the
ones Actual shows for your budget. **You are done.** On another computer, or
in another app, do [step 9](#9-connect-an-app) again.

Last, remove the administrator's session that `kc` left in Keycloak's
container:

```sh
docker compose exec -T keycloak rm -f /tmp/kcadm.config
```

## If something goes wrong

The log, `docker compose logs actual-budget-mcp`, has a line with a `code` for
each request it refused.

| you see | what to do |
| --- | --- |
| `provider-unreachable` | Keycloak hasn't started yet, or the server can't reach `https://id.example.com`. Wait two minutes after the first start, then open the address of step 5 again. |
| `no-token` and nothing after it | Every sign-in starts with this line. If nothing follows it, the app can't reach `id.example.com`, or its client ID isn't one of the realm's. |
| `wrong-audience` | The address in `people-realm.json` wasn't exactly `https://mcp.example.com/mcp`, with your name. Correct it as below. |
| `unknown-identity` | You signed in with an account that has no budget yet. Do step 8 with that account. |
| `not-allowed`, on the page | The account isn't in the group `budgets`: see step 6. |
| `client-refused`, on the page | `config/secrets/page-client-secret` isn't the page's secret. Run the last block of step 6 again, and restart the server. |
| `actual-unreachable`, on the page | The server can't reach Actual at `ACTUAL_ENROLL_SERVER_URL`. [Is it on the same machine?](#if-actual-runs-on-the-same-machine) |
| "Invalid parameter: redirect_uri", at Keycloak | The app's own address isn't the one in the realm. For Claude Code, use the port 3118. For ChatGPT, [add the one it shows](../inviting.md#another-redirect-address-for-chatgpt). |
| `network-failure`, `budget-not-found`, `invalid-connection` | The server knows you, and can't open your budget: [what each means](../troubleshooting.md#when-a-budget-doesnt-open). |
| `port is already allocated`, or `address already in use` | Another program is using that port. For 8080, change the left side in `compose.yaml`, as in `"127.0.0.1:8081:8080"`, and use 8081 in your own proxy, if you have one. For 80 or 443, you probably have a reverse proxy already: [use it](#if-you-already-have-a-reverse-proxy), and leave Caddy out. |

See [Troubleshooting](../troubleshooting.md) for other codes.

**To correct `people-realm.json`** after the first start, delete the realm and
let Keycloak read the file again. **This deletes every account,** so do it only
while you are setting up:

```sh
{
  kc delete realms/people
  docker compose restart keycloak
}
```

Then do step 6 again, which saves the new secret too, and restart the server
with `docker compose restart actual-budget-mcp`. Your account is a new one, so
add your budget again in step 8. In **Users**, on the page, remove the old
account. For ChatGPT, add its client again in step 9.

### If you have to sign in again too often

In this guide Keycloak makes the apps' tokens, so it also decides how long an app
stays connected. This server can make them itself: an app then stays connected
for up to 180 days, and you add it with the server's address alone. [Turn it
on](../auth/oauth.md#turn-it-on), on the server you made here.

### If Actual runs on the same machine

If it has an `https://` address of its own, use that one, and skip this. If it
only has a port, look at how Actual's own `compose.yaml` publishes it:

| under `ports` | does this server reach it? |
| --- | --- |
| `"5006:5006"` | yes |
| `"127.0.0.1:5006:5006"` | not on Linux: other containers can't reach it |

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
- forward responses without buffering them;
- for `id.example.com`, pass only `/realms/people/`, `/resources/` and
  `/.well-known/`, so that nobody reaches Keycloak's administration from the
  internet;
- be reachable by the server's own container at `https://id.example.com`. Many
  home routers don't let a machine reach itself by its public name. If yours
  doesn't, the log says `provider-unreachable`.

## Next steps

- [What you can ask](../examples.md), and [the tools](../tools.md)
- **Allow changes to your budget:** read [what to know
  first](../writes.md), then [turn on its write
  tools](../writes.md#on-a-server-with-passkeys-or-sign-in)
- [Add another budget](../enrolling.md#add-a-budget), on the same page
- [Invite someone](../inviting.md#with-sign-in)
- **Back up** `config`, `keycloak`, Docker's volume `keycloak-db`, which has
  the accounts, and [the server's database](../enrolling.md#backing-up). **Keep
  the sealing key (`config/secrets/sealing-key`) apart from the database:**
  together they open the budgets.
- [Update it](../container.md#update-it), after a backup
- [The enrollment page](../enrolling.md) and the [sign-in
  reference](../auth/oidc.md) have the details
