# On a server, with passkeys

For ChatGPT on the web, claude.ai and the Claude apps, phones included. Claude
Code works too. The server runs at an address of your own, and you sign in to it
with a *passkey*: your fingerprint, your face or the PIN of your device. There is
no password, and no other service to run.

This guide sets the server up just for you. You can [invite
others](../inviting.md#with-passkeys) once it works.

**When you finish,** you add the server's address to your AI app, sign in, and
ask about your budget. Access is read-only.

```mermaid
flowchart TD
    C["your AI app<br/>and browser"]
    subgraph machine [your machine]
        P["Caddy<br/>the reverse proxy: HTTPS"]
        S["actual-budget-mcp"]
    end
    A[(Actual server)]
    C -- "HTTPS" --> P
    P -- "mcp.example.com" --> S
    S -- "with your Actual key" --> A
```

**Do your users have accounts at a sign-in provider already?** They can [sign in
there instead](sign-in.md), or [have both](../auth/oauth.md#have-both).

## What you need

- **An always-on machine** with Linux and
  [Docker](https://docs.docker.com/engine/install/) (including `docker
  compose`). Use an account with access to `docker`, not root.
- **A domain name you own,** with a name in it for this server, such as
  `mcp.example.com`. **Choose it to last:** a passkey works only at the name it
  was made for.
- **Ports 80 and 443 open to the internet** on that machine. claude.ai and
  ChatGPT connect from their own servers.
- **An Actual server,** version 26.12 or later, reachable from this machine.
- **A device or a password manager with passkeys.** Recent phones, computers and
  browsers have them.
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
| `https://actual.example.com` | your Actual server's address |
| `1000:1000` | what `echo "$(id -u):$(id -g)"` prints |
| `Etc/UTC` | your time zone, such as `Europe/Lisbon` |

## 1. Make the folder

Everything is in one folder, `actual-budget-mcp-files`, in your home folder.

```sh
files="$HOME/actual-budget-mcp-files"
mkdir -p "$files/config/secrets" "$files/data"
chmod 700 "$files" "$files/config" "$files/config/secrets" "$files/data"
cd "$files"
```

Stay in this folder, and in this terminal, for all the steps. When you finish,
it contains:

```
actual-budget-mcp-files/
├── compose.yaml        what runs
├── Caddyfile           the reverse proxy
├── config/
│   └── secrets/        the two keys of step 2
└── data/               your account and your Actual key, encrypted
```

To write a file here, run `nano` with its name, such as `nano compose.yaml`,
paste the text, and save with Ctrl+O, Enter and Ctrl+X.

## 2. Make the two keys

The *sealing key* encrypts the Actual keys that the server keeps. The *signing
key* signs what it gives your AI app. This makes both, without showing them:

```sh
(
  umask 077; set -C
  image=ghcr.io/carlosrberto/actual-budget-mcp:0.10
  docker run --rm "$image" enrollment new-key > config/secrets/sealing-key
  docker run --rm "$image" enrollment new-signing-key > config/secrets/signing-key
)
wc -c config/secrets/*
```

You should see `44` for the sealing key, and over `200` for the signing key.

If it says `cannot overwrite existing file`, you ran it before. Keep the files it
made.

> [!WARNING]
> **Copy `config/secrets/sealing-key` somewhere safe,** apart from any backup of
> `data`. Without it, the server doesn't open its database: everyone has to
> start again. Anyone with both can open your budget.

## 3. Write the server's file

Save this as `compose.yaml`, with your own values in it:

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
      ACTUAL_PUBLIC_URL: https://mcp.example.com/mcp
      # Users sign in to this server, which gives their AI apps access.
      ACTUAL_AUTH_MODE: oauth
      ACTUAL_OAUTH_SIGNING_KEY_FILE: /config/secrets/signing-key
      ACTUAL_ENROLL_SIGN_IN: passkeys
      # The page where users add their budgets: /enroll.
      ACTUAL_ENROLL_SERVER_URL: https://actual.example.com
      ACTUAL_ENROLL_DATABASE: /data/people.sqlite
      ACTUAL_ENROLL_KEY_FILE: /config/secrets/sealing-key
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

**Which address goes in `ACTUAL_ENROLL_SERVER_URL`?**

| your Actual has | put |
| --- | --- |
| an `https://` address of its own | that one |
| only a port on this same machine, such as 5006 | `http://host.docker.internal:5006`, and [see that the port is open to it](sign-in.md#if-actual-runs-on-the-same-machine) |

`localhost` and `127.0.0.1` don't work, even on the same machine: in a
container they mean the container itself.

## 4. Set up HTTPS

Passkeys work only over HTTPS. A *reverse proxy* adds it in front of the server.

1. At your domain's DNS provider, add a record for the name, pointing to this
   machine's public address: type `A` for an IPv4 address, `AAAA` for an IPv6
   one.
2. Open ports 80 and 443 to it, in the firewall and in the router.
3. Save this as `Caddyfile`:

```caddyfile
mcp.example.com {
	header Strict-Transport-Security "max-age=31536000"
	reverse_proxy actual-budget-mcp:8080
}
```

## 5. Start the server and check it

```sh
docker compose up -d
sleep 10
docker compose ps actual-budget-mcp
docker compose logs --no-log-prefix --tail 2 actual-budget-mcp
```

You should see `(healthy)` in the `STATUS` column, and a line of the log with
`"event":"start","outcome":"ok"`.

Then check it **from outside your network**: on a phone on mobile data, or a
computer elsewhere, open this address, with your domain name in it.

```text
https://mcp.example.com/.well-known/oauth-authorization-server
```

You should see a text with `"issuer":"https://mcp.example.com"`. The same check
can fail from the server itself, as some home routers don't let a machine reach
its own public name.

## 6. Create your passkey

The server has no users yet. This prints a link that makes you its admin:

```sh
docker compose exec -T actual-budget-mcp \
  node dist/index.js enrollment admin-link
```

> [!WARNING]
> **Whoever uses the link first becomes the admin.** It works once, for an hour.
> Don't paste it in a chat. Open it on your own device, and finish at once: your
> browser's history may keep it, and it stops working once used.

1. **Open it in your browser,** on the device you want to sign in with. The link is
   long: if your terminal shows it on two lines, copy both, as clicking it may open
   only the first. You should see this page:

   <picture>
     <source media="(prefers-color-scheme: dark)" srcset="../images/set-up-this-server-dark.png">
     <img alt="The page Set up this server: a field for your name, and the button Create a passkey" src="../images/set-up-this-server-light.png">
   </picture>

2. **Type your name,** and choose **Create a passkey**. Your browser asks where
   to keep it, and for your fingerprint, your face or your PIN.
3. **Save the recovery codes** it shows, such as in a password manager. If you
   lose your passkey, one of them lets you create another. Then choose **I saved
   them**.

## 7. Connect your budget

You are now at the server's own page, where you paste a key from Actual:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../images/first-budget-dark.png">
  <img alt="The page Connect your budget, at its first step, API key: a field for the key, and the button Check the key" src="../images/first-budget-light.png">
</picture>

1. **In Actual,** open your budget and make an API key: **Settings**,
   **General**, **Security**, **API keys**, **Add key** ([in
   detail](../actual-key.md#make-an-api-key-as-yourself)). Copy it: Actual
   shows it once.
2. **Paste the key** under **API key**, and choose **Check the key**.
3. **Pick your budget.** If it is end-to-end encrypted, type its encryption
   password first. Choose **Use this budget**. The server opens it once, to
   check that it works.

You should see **You are connected**. To come back to this page, open
`https://mcp.example.com/enroll` and sign in with your passkey. [The enrollment
page](../enrolling.md#the-menu) says what is in its menu.

> [!WARNING]
> The key opens your budget and can change it. Paste it only on this page, never
> in an AI chat.

## 8. Connect an app

Your app needs the server's address, `https://mcp.example.com/mcp`, and nothing
else. Your browser opens, you sign in with your passkey if you aren't signed in,
and choose **Allow**.

- **Claude Code,** in a terminal on your own computer:

  ```sh
  claude mcp add --transport http --scope user \
    actual-budget-mcp https://mcp.example.com/mcp
  claude mcp login actual-budget-mcp
  ```
- **claude.ai and the Claude apps:** [add a
  connector](../clients/claude.md#signing-in-with-oauth), and keep the OAuth
  client that Claude chose.
- **ChatGPT:** [add the server](../clients/chatgpt.md#connect-it) with **OAuth**
  and a Client ID Metadata Document.

**Connect apps in your browser,** not in an app on your phone: some apps open a
window of their own, where a passkey doesn't work. A connector added at
[claude.ai](https://claude.ai) then works in the app on your phone too.

## 9. Ask your first question

In a new chat or session:

> Using actual-budget-mcp, what are my account balances?

The app asks for permission to use `list_accounts`. The balances should be the
ones Actual shows for your budget. **You are done.**

## If something goes wrong

The log, `docker compose logs actual-budget-mcp`, has a line with a `code` for
each request it refused.

| you see | what to do |
| --- | --- |
| "This browser can't use passkeys", or "You can't sign in from this window" | open the page in a full browser, such as Safari, Chrome, Edge or Firefox |
| "Part of the link is missing" | your terminal broke it in two lines: copy both, and open it again |
| "This link doesn't work" | it was used, or is over an hour old: make another as in [step 6](#6-create-your-passkey) |
| `passkey-refused` | the passkey isn't one of this server's, or was made for another address: see [changing the address](#changing-the-servers-address) |
| `host-not-public` | the page was opened by another name than `ACTUAL_PUBLIC_URL` has, or your proxy doesn't pass the original `Host` |
| `actual-unreachable`, on the page | the server can't reach Actual at `ACTUAL_ENROLL_SERVER_URL`. [Is it on the same machine?](sign-in.md#if-actual-runs-on-the-same-machine) |
| `port is already allocated`, or `address already in use` | another program is using that port. For 80 or 443, you probably have a reverse proxy already: [use it](#if-you-already-have-a-reverse-proxy), and leave Caddy out |

See [the page's own codes](../enrolling.md#error-codes) and
[Troubleshooting](../troubleshooting.md) for others.

### If you can't sign in

- **You have a recovery code:** on the sign-in page, choose **I can't use my
  passkey**, and type it.
- **You are an admin, and have none:** run the command of [step
  6](#6-create-your-passkey) again. The link now lets you create a new passkey.
  Your budgets and apps stay. With several admins, the command lists them: run it
  again with the id of one at its end.
- **You are another user, and have none:** ask an admin to [reset your
  sign-in](../enrolling.md#reset-someones-sign-in).

### Changing the server's address

A passkey works only at the name it was made for: the one in
`ACTUAL_PUBLIC_URL`, or in `ACTUAL_OAUTH_BROWSER_URL` [if you set
it](../auth/oauth.md#which-addresses-have-to-be-public). After you change that
name, nobody's passkey works, and the log says so at the start
(`passkeys-of-another-address`). Each user then creates a new one with a recovery
code, and an admin with the command of [step 6](#6-create-your-passkey). Every app
has to be added again, with the new address.

### If you already have a reverse proxy

Leave the `caddy` service and its volume out of `compose.yaml`, and skip the
`Caddyfile`. Send `mcp.example.com` to `http://127.0.0.1:8080`. The proxy has to
pass on the original `Host` and `Origin`, and forward responses without buffering
them. To pass only some paths, see [which addresses have to be
public](../auth/oauth.md#which-addresses-have-to-be-public).

## Next steps

- [What you can ask](../examples.md), and [the tools](../tools.md)
- **Add a second passkey,** on another device, in **How you sign in**
- **Allow changes to your budget:** read [what to know
  first](../writes.md), then [turn on its write
  tools](../writes.md#on-a-server-with-passkeys-or-sign-in)
- [Invite someone](../inviting.md#with-passkeys)
- **Let users sign in at a provider too,** if they have accounts at one: [have
  both](../auth/oauth.md#have-both)
- **Back up** `config` and [the server's database](../enrolling.md#backing-up).
  **Keep the two keys in `config/secrets` apart from the database:** together
  they open the budgets.
- [Update it](../container.md#update-it), after a backup
- [The enrollment page](../enrolling.md) and [the `oauth`
  mode](../auth/oauth.md) have the details
