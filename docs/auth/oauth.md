# Sign-in with this server's own tokens

Reference for `ACTUAL_AUTH_MODE=oauth`. **This server gives your users' AI apps
their tokens.** How users sign in to it is what `ACTUAL_ENROLL_SIGN_IN` chooses:

- **`passkeys`:** to this server itself, with a passkey and no provider. [The
  guide](../setup/passkeys.md) sets it up.
- **`provider`,** the default: at a sign-in provider of your choice. [The
  guide](../setup/sign-in.md) sets it up.
- **`both`:** either way, [as each user prefers](#have-both).

With a provider, this is how the mode differs from `oidc`:

| | `oauth` | `oidc` |
| --- | --- | --- |
| who makes an app's tokens | this server | the provider |
| how long an app stays connected | up to 180 days, which you can change | as long as the provider decides |
| adding an app | the server's address is enough for Claude, Claude Code and ChatGPT | you register each app at the provider, and users type its client ID |
| what the provider must do | sign users in | also give JWT access tokens for this server alone |
| users see which apps they connected, and can disconnect one | yes | no |
| needs [the enrollment page](../enrolling.md) | yes | no |
| a user taken out of the group at the provider | [goes on until their connection ends](#when-access-ends) | stops when their token can't be renewed, if the provider checks |

**Use this one,** unless you need what only [`oidc`](oidc.md) does.

- [Turn it on](#turn-it-on), on a server in the `oidc` mode
- [Passkeys or a provider](#passkeys-or-a-provider), or [both](#have-both)
- [Connect an app](#connect-an-app)
- [Which addresses have to be public](#which-addresses-have-to-be-public)
- [How long an app stays connected](#how-long-an-app-stays-connected), and
  [when access ends](#when-access-ends)
- [The signing key](#the-signing-key)
- [How a connection works](#how-a-connection-works)

## Turn it on

For a server in the [`oidc` mode](oidc.md), with the enrollment page. A new server
has this mode from the start, [with a provider](../setup/sign-in.md) or [with
passkeys](../setup/passkeys.md). Run the commands in the folder of `compose.yaml`.

Users stay enrolled, with their budgets. **Every app has to be added again,**
since the provider's tokens stop working here.

1. **[Back up the database](../enrolling.md#backing-up),** then [update the
   server](../container.md#update-it), as an older version doesn't have this mode.
2. **Make the signing key,** which signs the tokens:

   ```sh
   (umask 077; set -C; docker compose run --rm -T actual-budget-mcp \
     enrollment new-signing-key > config/secrets/signing-key)
   head -n 1 config/secrets/signing-key
   ```

   You should see `-----BEGIN PRIVATE KEY-----`, which isn't the secret part.
   If the second command printed nothing, the server is a version without this
   mode. Remove the empty file with `rm config/secrets/signing-key`, update the
   server, and run both again.
3. **In `compose.yaml`,** under `environment`, change the mode and add the key:

   ```yaml
         ACTUAL_AUTH_MODE: oauth
         ACTUAL_OAUTH_SIGNING_KEY_FILE: /config/secrets/signing-key
   ```

   Take out `ACTUAL_OIDC_SCOPES`, and `ACTUAL_OIDC_AUDIENCE` and
   `ACTUAL_ENROLL_DETAILS_FILE` if you have them: the server refuses to start
   with any of them in this mode.
   The other `ACTUAL_OIDC_` and `ACTUAL_ENROLL_` settings stay as they are.
4. **If your reverse proxy passes only some paths,** add [the new
   ones](#which-addresses-have-to-be-public). The guide's `Caddyfile` passes
   them all.
5. **Start it,** and check that it says where its tokens come from:

   ```sh
   docker compose up -d
   sleep 10
   curl -s https://mcp.example.com/.well-known/oauth-authorization-server
   ```

   You should see `"issuer":"https://mcp.example.com"`.

Then remove the server from each AI app, and [add it again](#connect-an-app).
At the provider, keep the page's own client. Those of the AI apps are no longer
used.

Every setting of the mode is in [Settings](../settings.md): those that start with
`ACTUAL_OAUTH_`.

## Passkeys or a provider

| | `passkeys` | `provider` |
| --- | --- | --- |
| who has the accounts | this server | the provider |
| a new user | an admin sends them [a link](../inviting.md#with-passkeys) | you make an account at the provider |
| who is an admin | whom another admin chooses, in [**Users**](../enrolling.md#with-passkeys) | whoever is in `ACTUAL_ENROLL_ADMINS` |
| someone who can't sign in | uses a recovery code, or an admin resets their sign-in | asks the provider's administrator |
| [the principals file](../principals.md) | can't be used | works beside the page |
| settings of a provider | none may be set | `ACTUAL_OIDC_ISSUER`, and the page's client and claim |

If you have no provider yet, choose `passkeys`: there is nothing else to run.

### Have both

With `ACTUAL_ENROLL_SIGN_IN=both`, the sign-in page has **Sign in with a passkey**
and **Sign in another way**, which goes to the provider. Someone who uses both has
one account, with the same budgets and apps: they [link
them](../enrolling.md#link-your-account-at-the-provider) in **How you sign in**.

It has the settings of each, and [the principals file](../principals.md) works
beside it. Who may enroll is whoever `ACTUAL_ENROLL_ALLOWED` lets in, and whoever an
admin invites. What an admin sees and can do is in [the enrollment
page](../enrolling.md#with-a-provider-and-passkeys).

> [!IMPORTANT]
> **The provider has to say when users sign in,** with `auth_time` in the ID token,
> and ask again when this server tells it to (`prompt=login` and `max_age`). Without
> that, those who sign in there can't add a passkey, nobody can link an account
> there, and the page says why.

#### Add passkeys to a server with a provider

**The server has to be in the `oauth` mode first.** In the `oidc` mode, AI apps sign
in at the provider themselves: [turn this mode on](#turn-it-on) before. It also
has to be over HTTPS, at a name that will stay: a passkey works only at the name it
was made for.

1. [Back up the database](../enrolling.md#backing-up).
2. In `compose.yaml`, under `environment`, add `ACTUAL_ENROLL_SIGN_IN: both`. The
   other settings stay as they are.
3. Run `docker compose up -d`. Everyone stays enrolled, with their budgets, their
   apps, and whether you disabled them.
4. Tell your users that they can add a passkey, in **How you sign in**. Those in the
   principals file can't: it says what they have.

**If you go back to `provider`,** they keep all that too. Two kinds of users don't
sign in as before:

- **Those you invited** can't sign in, and their apps are refused, until you have
  `both` again: the log says how many (`passkeys-off`).
- **Someone who linked or unlinked an account** is, at the provider, who that account
  was here at first, without the budgets they added with the other. If they then add
  budgets or connect apps, having `both` again doesn't join the two, and the log says
  how many there are (`enrolled-and-linked`). [What to do](../troubleshooting.md).

#### Add a provider to a server with passkeys

1. At the provider, make a client for the page, with the redirect address
   `https://mcp.example.com/enroll/callback`, and a group for who may enroll.
2. In `compose.yaml`, change `ACTUAL_ENROLL_SIGN_IN` to `both`, and add
   `ACTUAL_OIDC_ISSUER`, `ACTUAL_ENROLL_CLIENT_ID`, `ACTUAL_ENROLL_ALLOWED` and
   `ACTUAL_ENROLL_ADMINS`. [Settings](../settings.md) has the others that your
   provider may need.
3. Run `docker compose up -d`. Passkeys work as before.
4. Tell your users to sign in with their passkey, and to choose **Link my account**
   in **How you sign in**. If they start with **Sign in another way**, they get a
   second account.

#### Go from a provider to passkeys alone

Have both first:

1. With `both`, have each user add a passkey, and wait until all have one: **Users**
   says how each signs in.
2. In **Users**, where it says "By their group at the sign-in service", have another
   admin choose **Make admin**. Do it before anything else: the group counts only
   while someone is signed in at the provider, and won't count at all afterwards.
3. Disable whoever the provider no longer lets in. This server knows only what the
   provider said when they last signed in there. The start with passkeys alone
   disables those it had refused, as there is no provider to ask any more, and the log
   says how many (`not-allowed-turned-off`). An admin can enable them in **Users**,
   and then it stays so. It disables the last admin too, if the provider had refused
   them: the log says so, and step 5 is the way back.
4. Set `ACTUAL_ENROLL_SIGN_IN` to `passkeys`, and take out the provider's settings
   and `ACTUAL_PRINCIPALS_FILE`.
5. If no admin is left, as when you were the only one and by your group, or were
   disabled, make one
   [with the command](../setup/passkeys.md#6-create-your-passkey). It is a new
   account: with it, enable your own if it is disabled, and make it an admin. Then,
   from your own, remove the new one.

The server refuses to start with `passkeys` while someone with a budget or a
connected app has no passkey: they couldn't sign in, and their apps would stop. Go
back to `both` until they have one, or remove them in **Users**.

## Connect an app

Users give their app the server's address, `https://mcp.example.com/mcp`, and
nothing else. Their browser opens, they sign in, and this page asks. The window that
some apps open can't use a passkey: with passkeys alone, connect those in a full
browser. With [both](#have-both), **Sign in another way** works there too.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../images/allow-an-app-dark.png">
  <img alt="The page Let Claude reach your budgets?: the address the app is from, where the browser goes next, what it can do in each budget, and the buttons Allow and Don't allow" src="../images/allow-an-app-light.png">
</picture>

It always asks, also when they are signed in already. Someone with no budget here
yet adds one first, and then comes back to this page. **Use another account** asks
for another passkey, or has the provider ask them to sign in again
(`prompt=login`). If the provider still brings them back as the same user, they
sign out there first.

> [!WARNING]
> **An app chooses its own name,** so look at the addresses, which it can't
> choose. The page warns about an app that isn't from `claude.ai` or
> `chatgpt.com`. Tell your users to allow only what they were connecting
> themselves.

In each app:

- **Claude Code:**

  ```sh
  claude mcp add --transport http --scope user \
    actual-budget-mcp https://mcp.example.com/mcp
  claude mcp login actual-budget-mcp
  ```
- **claude.ai and the Claude apps:** [add a
  connector](../clients/claude.md#signing-in-with-oauth), and keep the OAuth
  client that Claude chose.
- **ChatGPT:** [add the server](../clients/chatgpt.md#connect-it) with **OAuth**
  and a Client ID Metadata Document. There is no client ID to type, and no
  redirect address to copy.

These apps identify themselves with a *client ID metadata document*: a page of
their maker's, which this server reads. To take only some apps, list the
addresses of their documents in `ACTUAL_OAUTH_APPS`.

### An app that asks for a client ID

An app with no such document is added by an admin, once, in **Added apps** on the
enrollment page: its name, and its return address as its documentation has it.
Users then find its client ID in **Connect an app**. [The
steps](../enrolling.md#added-apps).

There is no dynamic registration: nobody but an admin can add an app.

## Which addresses have to be public

An AI app on the web calls some addresses from its own servers. The others are
opened only by your users' browsers:

| path | who asks | public? |
| --- | --- | --- |
| `/mcp` | the AI app | yes |
| `/.well-known/oauth-protected-resource/mcp` | the AI app | yes |
| `/.well-known/oauth-authorization-server` | the AI app | yes |
| `/token`, `/revoke` | the AI app | yes |
| `/authorize`, and what is under it | a browser | no |
| `/enroll`, and what is under it | a browser | no |
| the sign-in provider, if there is one | a browser, and this server | no |

With one address for everything, pass all of them to this server.

**If your address has more before `/mcp`,** as in
`https://example.com/budget/mcp`, the proxy removes that part, `/budget/token`
becoming `/token`, but leaves both `/.well-known/` addresses as they are. Those
have it at their end: `/.well-known/oauth-authorization-server/budget`.

### A private address for the browser

The browser's pages can have an address of their own, which only your network
or VPN reaches:

```yaml
      ACTUAL_HTTP_ALLOWED_HOSTS: mcp.example.com, budgets.example.com
      ACTUAL_OAUTH_BROWSER_URL: https://budgets.example.com
```

- **The page moves there,** to `https://budgets.example.com/enroll`. The public
  address has neither it nor `/authorize` any more: both are a 404 there.
- **At the provider,** change the redirect address of the page's client to
  `https://budgets.example.com/enroll/callback`.
- **With passkeys,** choose it before anyone has one: a passkey works only at the
  name it was made for, which is this one.
- **In the proxy,** pass only the public paths of the table at
  `mcp.example.com`, and `/authorize` and `/enroll` at the other, with the
  original `Host`.
- **Users have to be on that network to connect an app,** and not to use it
  afterwards.

> [!NOTE]
> Try this with each app you use. It can't work with one whose own servers open
> `/authorize`, instead of the browser.

**This server also connects out,** to read an app's document, such as at
`claude.ai` or `chatgpt.com`. It follows no redirect, and never connects to an
address of a private network for this. It asks your DNS servers for the name, and
doesn't look in `/etc/hosts`.

### Limit how often one address may ask

Anyone can open `/authorize` and ask at `/token`, before they sign in. That leaves
nothing in this server, but answering a flood of it takes the server's time. It
sees only the proxy's address, so the limit has to be **in the proxy**: for each
client address, such as 60 requests a minute to `/authorize`. Limit `/token` and
`/mcp` with care: an AI app on the web asks for all its users from a few
addresses.

**With passkeys, limit `/enroll/recover` too,** such as to 10 requests a minute.
Only a few recovery codes are checked at once, so while someone floods it, your
users can't use theirs. Signing in with a passkey goes on.

## How long an app stays connected

| what | how long | setting |
| --- | --- | --- |
| a connection, whatever its use | 180 days, then the user connects it again | `ACTUAL_OAUTH_MAX_DAYS` |
| a connection that isn't used | 60 days | none |
| an access token | 60 minutes, then the app renews it by itself | `ACTUAL_OAUTH_TOKEN_MINUTES` |

- **A renewal doesn't ask the provider anything.** Apps go on working while the
  provider is down, or after the user signs out there.
- **A restart disconnects nobody,** unless an app was renewing just as the server
  stopped, and it was away for over a minute. Someone in the middle of connecting
  an app starts again from the app.
- **When this server can't tell,** as with its database out of reach, it answers
  `503`, and the app keeps its tokens.
- **A refresh token is replaced at each renewal.** The one before works for 60
  seconds more, for an app that renews twice at once or didn't get the answer.
- **Two can't go on with the same one.** When an app and someone who stole its
  token have both renewed, the connection ends for both, and the user connects
  the app again. An app that keeps two copies of its tokens ends it too. If the
  app is never used again, nothing notices: users should disconnect the apps
  they no longer use.

## When access ends

| what happens | what ends |
| --- | --- |
| a user disconnects an app, in **Connected apps** | that app, at once |
| an admin turns a user off or removes them, or they remove all their budgets | all their apps, at once |
| with passkeys, someone uses the link of [a reset](../enrolling.md#reset-someones-sign-in) | all their apps, at once |
| an admin removes an app, in **Added apps** | it, for everyone, at once |
| you take a user out of the principals file | all their apps, at the restart |
| someone signs in at the provider, and is no longer allowed | all their apps |

Turning a user on again doesn't connect their apps again.

> [!WARNING]
> **Taking a user out of the group at the provider doesn't disconnect their
> apps.** This server asks the provider only when someone signs in, so it
> doesn't know. Their apps go on until the connection is over, 180 days at
> most. With [both](#have-both), their passkey goes on working too. To stop someone,
> turn off their switch in [**Users**](../enrolling.md#users).

## The signing key

It signs every access token. Without it, or with one in the database's folder,
the server doesn't start.

> [!WARNING]
> **Keep it apart from the database and its backups.** Someone with both can make
> tokens that open your users' budgets. Someone with only one of them can't.

**You don't need a backup of it.** If you lose it, make another.

**To change it,** if someone may have seen it:

```sh
(
  umask 077
  docker compose run --rm -T actual-budget-mcp \
    enrollment new-signing-key > config/secrets/new-signing-key &&
  mv config/secrets/new-signing-key config/secrets/signing-key
)
docker compose restart actual-budget-mcp
```

The tokens signed by the one before stop working at once. Each app gets a new one
by itself, at its next request, and nobody has to sign in.

If someone may have had the database **and** the sealing key, that is another
matter: see [changing the sealing key](../enrolling.md#changing-the-sealing-key).

## Users of the principals file

They can use this mode if their entry has an
[`oidcIdentity`](oidc.md#linking-users-to-budgets). Their apps reach the budgets
of the file. The enrollment page's database is needed even if everyone is in the
file, as their connections are there.

**An entry for a group can't use it.** With a claim that is a list, such as
`groups`, nobody can sign in to the page, which has to tell one user from
another. Use the `oidc` mode for that.

## How a connection works

```mermaid
sequenceDiagram
    participant C as user A's AI app
    participant B as user A's browser
    participant S as this server
    participant P as the sign-in provider
    C->>S: POST /mcp, with no token
    S-->>C: 401, and where the metadata is
    C->>S: GET both documents under /.well-known/
    S-->>C: where to send the user, and where to ask for tokens
    C->>B: opens /authorize
    B->>S: GET /authorize, with the app's client ID
    Note over S: Reads the app's document.<br/>Is the return address one of its own?
    S-->>B: to the page
    opt not signed in to the page
        alt with a provider
            B->>P: signs in
            P-->>B: back to the page
        else with a passkey
            B->>S: an answer signed by their passkey
        end
    end
    B->>S: "Allow"
    S-->>B: to the app's return address, with a code
    B->>C: the code
    C->>S: POST /token, with the code and the PKCE proof
    Note over S: Keeps the connection, and<br/>a hash of the refresh token
    S-->>C: an access token and a refresh token
    C->>S: POST /mcp, with the access token
    Note over S: Did this server sign it, for this address?<br/>Is its connection still there, and whose is it?
    S-->>C: user A's answer
    loop when the access token is over
        C->>S: POST /token, with the refresh token
        S-->>C: new ones: the provider isn't asked
    end
```

- **Each request looks for its connection,** so ending one works at once, and
  not when a token is over.
- **Only the browser that the app opened can allow it.** A link to the page
  that someone sends to another person says to start again.
- **No token is stored:** of a refresh token the database has a hash, and of an
  access token nothing.
- **Each connection in the database is sealed** with a key made from the sealing
  key. One that is added or changed by someone who doesn't have it lets nobody
  in.

Who holds which secret is in [How it
works](../how-it-works.md#where-secrets-are-kept). The codes in the log are in
[Troubleshooting](../troubleshooting.md#with-oauth).

Why it is built this way: decisions
[0054](../decisions/0054-the-server-gives-apps-its-own-tokens.md) and, for
passkeys, [0055](../decisions/0055-people-sign-in-with-a-passkey.md).
