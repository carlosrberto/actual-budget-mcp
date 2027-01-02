# The enrollment page

The server has a page at `/enroll`, such as `https://mcp.example.com/enroll`.
There, users sign in, paste their Actual API key and pick their budget. Admins
manage the users there too.

**Users sign in with [a passkey](setup/passkeys.md), or at [a sign-in
provider](setup/sign-in.md), or [either way](auth/oauth.md#have-both):** either
guide sets the page up. This page covers the details:

- [The menu](#the-menu): **Budgets**, **Add a budget**, **Connect an app** and,
  for admins, **Users**. With [this server's own tokens](auth/oauth.md), also
  **Connected apps** and **Added apps**, and with passkeys, **Sign-in options**.
  To add a user, see [Invite and remove users](inviting.md)
- [Before upgrading](#before-upgrading), [backups](#backing-up) and
  [changing the sealing key](#changing-the-sealing-key)
- [When it refuses](#error-codes)
- [Add the page to a server you have](#add-the-page-to-a-server-you-have), and
  [the details file](#the-details-file)

**Everyone starts at the same page,** with only **Sign in**. After that, a user
with no budget yet sees the three steps to connect one: **API key**, **Budget**
and **Connected**. A user who has one sees their budgets.

The settings and the log call it *enrolling*. The page is optional: without it,
you list each user in the [principals file](principals.md). The two work side
by side, except with passkeys alone: nobody in the file could sign in. A user of the
file who signs in to the page sees that their budget is connected, and can
connect an app.

## The menu

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/budgets-dark.png">
  <img alt="The page Your budgets: Household, read and write, and Shop, read-only, each with Rename, Replace the key, Details and Remove" src="images/budgets-light.png">
</picture>

| in the menu | what you do there | who sees it |
| --- | --- | --- |
| [Budgets](#budgets) | see your budgets, rename or remove one | everyone who signs in |
| [Add a budget](#add-a-budget) | paste a key, for another budget or to replace one | anyone with a budget here |
| [Connect an app](#connect-an-app) | copy what to type in your AI app | anyone connected |
| [Connected apps](#connected-apps) | see the apps you connected, or disconnect one | anyone connected, with [this server's own tokens](auth/oauth.md) |
| [Sign-in options](#sign-in-options) | add or remove a passkey, make new recovery codes and, with [both](auth/oauth.md#have-both), link your account at the provider | everyone who signs in, with [passkeys](setup/passkeys.md) |
| [Users](#users) | stop a user, or allow changes to a budget; with passkeys, also invite one | admins |
| [Added apps](#added-apps) | add an app that asks for a client ID | admins, with this server's own tokens |

The first time, **Budgets** asks for your key: the guide goes through it ([with
passkeys](setup/passkeys.md#7-connect-your-budget), [with
sign-in](setup/sign-in.md#8-connect-your-budget)). What you change on the page takes effect at your app's next
question.

**The server's version** is at the bottom of the menu, for admins and anyone
with a budget here.

**The page signs you out** after 15 minutes without using it, and after an hour
in any case. Your AI app stays signed in.

## Budgets

Each of your budgets says **Read-only** or **Read and write**, which is what
your AI app can do in it. An admin [changes that](writes.md).

### Rename, replace the key, or remove

Each budget has these below its name:

- **Rename:** the new name works at once, and the old one stops working. A name
  has up to 50 characters. Naming your first budget also stops what your app
  was doing in it right then: ask again.
- **Replace the key:** opens **Add a budget**. Paste the new key, choose
  **Check the key**, then **Give it this key**. Everything else stays the same,
  including whether its write tools are on. Then delete the old key [in
  Actual](actual-key.md#keeping-the-key-safe).
- **Details:** its Sync ID, and the id that admins and the log use for it: `b-`
  and 12 characters. Only you and your AI app see its name.
- **Remove:** anything your app was doing in that budget stops at once. Your
  other budgets aren't affected. With only one left, you no longer name it in
  your questions.

**Remove all your budgets,** at the end of the page, removes them all at once,
with their keys.

### Move to another Actual server

After you change `ACTUAL_ENROLL_SERVER_URL`, everyone's AI app is refused until
they paste a key from the new server. With one budget, the one they pick takes
its place, keeps its name, and starts read-only again. With several, the page
names those whose key is for the old server: each needs a new key, or to be
removed.

## Add a budget

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/add-a-budget-dark.png">
  <img alt="The page Add a budget: a field for the API key, and the button Check the key" src="images/add-a-budget-light.png">
</picture>

1. In Actual, open the other budget and [make a key
   there](actual-key.md#make-an-api-key-as-yourself): a key opens only the
   budget it was made in.
2. On the page, open **Add a budget**, paste it and choose **Check the key**.
3. Under **What to call it**, give the new budget a name, such as "Shop". The
   first time, name the one you have too, such as "Household".
4. Choose **Add this budget**.

The new budget is **Read-only** until an admin turns on its write tools. A key
that opens several budgets stays on the page for ten minutes, to add the others
without pasting it again.

**With two or more budgets, say the name in each question:** "in Household,
what's left for groceries?" A question without one is refused, never answered
from one of them. A chat that was open before may need to start again to see the
names.

## Connect an app

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/connect-an-app-dark.png">
  <img alt="The page Connect an app: the address of the server, with a button to copy it" src="images/connect-an-app-light.png">
</picture>

It shows what to type in your AI app, with buttons to copy it: the server's
address, which is enough for Claude, Claude Code and ChatGPT. The steps in each
app are in its own guide: [Claude
Code](clients/claude-code.md#with-sign-in), [claude.ai and the Claude
apps](clients/claude.md#signing-in-with-oauth) or
[ChatGPT](clients/chatgpt.md#connect-it).

The page also has the client ID of each app in [Added apps](#added-apps). In the
[`oidc` mode](auth/oidc.md), it has what you put in [the details
file](#the-details-file) instead, such as the client ID of each app.

## Connected apps

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/connected-apps-dark.png">
  <img alt="The page Connected apps: Claude and Claude Code, each with its address, when it was connected and last renewed, and the button Disconnect" src="images/connected-apps-light.png">
</picture>

Only with [this server's own tokens](auth/oauth.md). It lists the apps you
allowed: where each is, when you connected it, and when it last renewed its
tokens, which an app in use does about once an hour.

**Disconnect** stops an app at once. To use it again, connect it again from the
app. If you don't know one of them, disconnect it.

## Sign-in options

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/sign-in-options-dark.png">
  <img alt="The page Sign-in options: two passkeys, each with Rename and Remove, the button Add a passkey, and how many recovery codes are left" src="images/sign-in-options-light.png">
</picture>

Only with [passkeys](setup/passkeys.md).

- **Add a passkey** for a device that can't use the ones you have. You can have
  10. A passkey in a password manager works on every device that has it.
- **Rename** one, to know which is which. It starts as the browser and the system
  it was made in.
- **Remove** one you no longer use, or whose device you lost. It signs you out
  everywhere else. Your only passkey can't be removed: add another first. Delete
  it in the device or password manager too.
- **Create new codes,** if you lost the recovery codes or someone saw them. The
  ones before stop working.

**To change these, you use your passkey again,** unless you did in the last five
minutes. The page then brings you back: press the button again. With your account at
the provider linked, you can sign in there again instead.

### Link your account at the provider

Only with [a provider and passkeys](auth/oauth.md#have-both), where either one
opens your account, with the same budgets and apps.

- **You were invited, and have an account at the provider too:** choose **Link my
  account** and sign in there. The page names both accounts, and links them once
  you say so.
- **You came from the provider:** it is linked already. Choose **Add a passkey**,
  and save the recovery codes that come with the first one.
- **Unlink it** once you have a passkey. It signs you out everywhere else, and that
  account then opens nothing here. Link it again whenever you like.

**Two accounts with budgets or connected apps are never joined.** If the one at the
provider already has some here, it can't be linked to another: keep using it, and
**Add a passkey** there. An account that someone else here has linked, that an admin
stopped, or that is in the principals file can't be linked either. And someone who
came from the provider can link again only the account they came with.

**Someone in the [principals file](principals.md) can't add a passkey:** the file
says what they have. Someone who had one before you put them in the file keeps it,
and it opens the same budgets.

**Your last way in can't be removed.** With your account linked, you can remove your
only passkey: its recovery codes are deleted with it.

**If you lost your passkey,** sign in at the provider. Where the page asks for the
passkey again, choose **Can't use your passkey? Sign in again instead**. Then remove
the old one, and add another.

### Use a recovery code

If you can't use your passkey, choose **I can't use my passkey** on the sign-in
page, and type one of your codes. Then create a new passkey at once: until you do,
anyone at that browser could. Leave **Remove my old passkeys** on if you lost a
device. Your budgets and apps stay as they are, and that code is used up.

Without a code, sign in at the provider if [your account there is
linked](#link-your-account-at-the-provider), or ask an admin to [reset your
sign-in](#reset-someones-sign-in). An
admin can also [use the command](setup/passkeys.md#if-you-cant-sign-in).

## Users

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/users-dark.png">
  <img alt="The page Users: a table with each user's state, their budgets with a switch for the write tools, and Remove" src="images/users-light.png">
</picture>

**With [passkeys](setup/passkeys.md), the page has more:** see
[below](#with-passkeys). With a provider, users whose group is in
`ACTUAL_ENROLL_ADMINS`, such as you, are *admins*, and have **Users** in the menu.
For each user who enrolled, it lists:

- **User:** the name the provider gives, and their id in the server's log;
- **State:** a switch, on while they are enrolled;
- **Budgets and write tools:** each budget by its id in the log, with a switch;
- **Enrolled** and **Last changed:** when.

It never shows a key, a budget's name or a Sync ID. Users of the principals file
are listed by id, and changed there.

| control | what it does |
| --- | --- |
| The switch under **State**, off | stops the user at once, their AI app included. They can't enroll again until enabled, though they can remove their key |
| The same switch, on | lets them back in, with the key they had. If they removed it, they enroll again. With [this server's own tokens](auth/oauth.md), they also connect their apps again |
| The switch beside a budget | turns [writes](writes.md) on or off in that budget, and stops only what runs in it. Every budget added starts with them off |
| **Remove** | deletes them and their key. If they are still allowed to enroll, they may come back |

A question being answered is cut short. A change being made may be saved or
not (`write-unconfirmed`).

> [!WARNING]
> **Taking a user out of the group at the provider doesn't stop them.** Who
> may enroll is asked when they sign in to the page, not at each question from
> their AI app. To stop a user, turn off their switch under **State**.

If they are leaving, follow [remove
someone](inviting.md#remove-someone-with-sign-in).

An admin who signed in stays one until that session ends, an hour at most,
whatever changes at the provider.

### With passkeys

The list has everyone with an account, with a budget or not. The switches work as
above. Also:

| control | what it does |
| --- | --- |
| **Invite someone** | makes [a link to send them](inviting.md#with-passkeys), which works once, for a day |
| **Cancel the invitation,** under **Waiting to join** | the link stops working |
| **Make admin**, **Remove as admin** | takes effect at once. Links that someone made as an admin stop working when they no longer are one |
| **Reset sign-in** | makes a link for someone who can't sign in: [below](#reset-someones-sign-in) |
| **Remove** | deletes the user, their passkeys and their keys. They come back only with a new invitation |

**Admins can't see anyone's budgets or keys.** The only admin can't be removed,
disabled or made a user: make another one first.

**To invite, enable or remove someone, reset a sign-in or change who is an admin,
you use your passkey again,** unless you did in the last five minutes. The same
goes for disabling an admin. Disabling any other user takes one step.

### With a provider and passkeys

With [both](auth/oauth.md#have-both), the page works [as with
passkeys](#with-passkeys), and says how each user signs in. Also:

- **Everyone the provider's rule lets in is in the list** from their first sign-in,
  with a budget or not. Those you invite don't need an account at the provider.
- **Someone is an admin** because another admin made them one, whichever way they
  sign in, or because their group is in `ACTUAL_ENROLL_ADMINS`. The group counts
  only while they are signed in at the provider: with their passkey, they are a
  user. Choose **Make admin** beside them to make them one either way. **Remove as
  admin** takes back only that, and not what their group gives.
- **Disable** and **Remove** hold for both ways. Someone you remove can come back
  while the provider's rule still lets them in: disable them instead.
- **Reset sign-in** is for whoever can't sign in either way. It disconnects their
  account at the provider too.

> [!WARNING]
> **Taking a user out of the group, or deleting their account at the provider,
> doesn't stop their passkey.** This server hears of it only if they sign in there
> again. Then they can add no budget, and their apps are disconnected, whichever way
> they sign in next. To stop someone, disable them here.

### Reset someone's sign-in

Only for a user who can't use any passkey and has no recovery codes. With a provider
too, only if they can't sign in there either, as when they lost that account.

1. In **Users**, choose **Reset sign-in** beside them, and **Create the link**.
2. Send them the link privately. It works once, for a day. Nothing changes until
   it is used.
3. They open it on their own device, and create a new passkey at once. **Their old
   passkeys, recovery codes and saved Actual keys are then deleted, and their apps
   are disconnected:** they connect their budgets and apps again. So is their
   account at the provider, if there is one: to sign in with it again, they
   [link it](#link-your-account-at-the-provider).

All of it goes so that an admin can't use the link to read their budgets: neither the
ones they have, nor the ones they would add later by signing in at the provider.

**If they created no new passkey, somebody else may have used the link.** They notice
when they sign in at the provider:

- **They came from the provider:** the page says that their account isn't linked any
  more.
- **They were invited, and had linked their account there:** their page is empty, as
  they get a new account. Tell them not to add a budget to it, and to ask an admin for
  another reset first.

Reset the sign-in of the account they had again, and send them the new link: the other
passkey then stops working. Once they have a passkey, they can link their account at
the provider again, and the empty one goes.

Someone who is in the [principals file](principals.md) and has no passkey has nothing
to reset.

## Added apps

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/add-an-app-dark.png">
  <img alt="The page Added apps: an app that was added, with its client ID and return address, and the form Add an app, with a name, a return address and whether it has a client secret" src="images/add-an-app-light.png">
</picture>

Only with [this server's own tokens](auth/oauth.md), and only for admins. Claude,
Claude Code and ChatGPT need nothing here. For an app that asks for a client ID:

1. Type its **Name**, which users see when they are asked to allow the app.
2. Type its **Return address**, exactly as its documentation has it. It may call
   it a redirect URI or a callback URL.
3. Leave **Client secret** as **None**, unless the app requires one. Then choose
   **Generate a secret**, and copy it when the page shows it: it does so once.
4. Choose **Add the app**.

Users find its client ID in **Connect an app**. You give them the secret, if there
is one. Neither opens a budget: each user still signs in and allows the app.

**Remove** disconnects it for everyone, at once. To change an app, remove it and
add it again.

## Before upgrading

**Back the database up first** ([below](#backing-up)). A new version may
update the database when it starts, and says so in the log, with the versions
before and after (`"code":"database-updated"`). An older version refuses the
file from then on, so the only way back to it is the backup made before,
which also undoes every change made on the page since. 0.8.0, for example,
updates the database of 0.7.0.

If the log also says `database-not-compacted`, the update is done and the file
works. Only making the file smaller failed, which needs free space for a copy
of it. The server doesn't try that again.

## Backing up

While the server runs, in the folder of `compose.yaml`:

```sh
docker compose exec -T actual-budget-mcp \
  node dist/index.js enrollment backup /data/people-backup.sqlite
```

The copy is then `data/people-backup.sqlite`. Move it somewhere else.

It writes a new file, and refuses a path that has one, or that is in the
sealing key's folder. The copy is checked, and removed if it came out damaged.
Don't copy the database yourself while the server runs: it may be in the middle
of a change.

**The keys in it are encrypted,** but it says who is enrolled, with their Sync
IDs and the names they gave their budgets, and with passkeys, which ones they
have. None of that signs anyone in. With the sealing key beside it, it
is everyone's budgets, so **keep the two apart.**

With [this server's own tokens](auth/oauth.md), it also says which apps each user
connected, and has no token. **Keep the signing key apart from it too:** with
both, someone can make a token that opens a budget.

### Restore a backup

1. Stop the server.
2. If there is a `people.sqlite-journal` beside the database, delete it. It
   belongs to the database you are replacing, and would be written into this
   one.
3. Put the backup in the database's place, owned by the same account, with
   mode `600`.
4. Check that the key file still has the sealing key that the backup was made
   with.
5. Start the server.
6. Look at **Users**. Changes made after the backup are undone: disabled
   or removed users are active again, and so are their old budgets and names.
   With [this server's own tokens](auth/oauth.md), apps that were disconnected
   since are connected again, even one that was ended because its token may have
   been stolen: have each user look at **Connected apps**, and disconnect what
   they don't use. Apps that renewed since the backup have to be connected again.
   With passkeys, those removed since work again, and so do the recovery codes
   used since and the accounts unlinked since: have each user look at **How you
   sign in**, remove what they lost, and make new codes.

A backup made by an older version is updated when the server starts on it
([before upgrading](#before-upgrading)).

## Changing the sealing key

Change it if someone may have seen it, or from time to time. The file has one
key per line: the first encrypts, and all of them decrypt.

1. Make a new one, and put it as the **first line**, above the old. In the
   guide's folder:

   ```sh
   (
     umask 077; set -C
     docker run --rm ghcr.io/carlosrberto/actual-budget-mcp:0.12 \
       enrollment new-key > config/secrets/new-sealing-key &&
     cat config/secrets/sealing-key >> config/secrets/new-sealing-key &&
     mv config/secrets/new-sealing-key config/secrets/sealing-key
   )
   ```
2. Restart: `docker compose restart actual-budget-mcp`. Before it serves
   anyone, the server encrypts every key of every budget again with the new
   one, and seals the connected apps and the passkeys again. Nobody is
   disconnected.
3. Take the old line out, and restart again. Backups made before need the old
   key: keep it with nothing else, or make a new backup and delete them.

If the old line goes too early, the server refuses to start and says so; put
it back. If someone may have had the database **and** the sealing key, changing
it isn't enough: everyone has to revoke their key in Actual. With [this server's
own tokens](auth/oauth.md), they also disconnect every app they don't know.

## How enrollment works

With a sign-in provider. With a passkey, the first steps are one: the browser
sends an answer that the passkey signed, for this server and this sign-in alone.

```mermaid
sequenceDiagram
    actor P as a user's browser
    participant S as the main process
    participant O as the sign-in provider
    participant W as a worker
    participant A as Actual server
    P->>S: sign in
    S-->>P: to the provider, with what to check<br/>later sealed in a cookie
    P->>O: signs in
    O-->>P: back to the page, with a code
    P->>S: the code
    S->>O: the code, and the PKCE proof
    O-->>S: an ID token
    Note over S: Is it signed, for the page, and for this sign-in?<br/>Is it one user? May they enroll?
    S-->>P: a session
    P->>S: their Actual key
    S->>W: the key
    W->>A: which budgets does it open?
    A-->>W: their names and Sync IDs
    W-->>S: the same
    S-->>P: pick one
    P->>S: the budget, and its encryption password
    S->>W: open it, as a read does
    W->>A: downloads it
    W-->>S: it opens
    Note over S: Encrypts the key for this user's row,<br/>and only now writes it
    S-->>P: connected, and what to type in the AI app
```

- **Nothing is stored until the budget has opened.** Until then the pasted key
  is in memory, for 10 minutes at most, and it is never sent back to the
  browser.
- **A user can have 5 keys checked in 10 minutes,** one at a time.
- **The page runs one script of its own,** for the copy buttons, the light or dark
  theme, and passkeys.
  Every change is a form that only the page itself can send.

Why it is built this way: decisions
[0020](decisions/0020-enrolled-people-in-node-sqlite.md) to
[0027](decisions/0027-connection-details-are-a-list.md), [0031](decisions/0031-connection-details-by-client-and-from-files.md) and
[0044](decisions/0044-one-script-on-the-page.md).

## Add the page to a server you have

For a server with [sign-in](auth/oidc.md) at a provider, whose users are in a
[principals file](principals.md). A new server gets the page from [the
guide](setup/sign-in.md). Run the commands in the folder of `compose.yaml`.

### 1. Make a client for the page

At the provider, make another client, for the page alone. It uses the
authorization code flow with PKCE (`S256`). Its redirect address is the
server's, with `/enroll/callback` in place of `/mcp`:

```text
https://mcp.example.com/enroll/callback
```

Don't use the AI apps' own client. What the page gets when a user signs in
would then open their budget, so the server refuses to start if the page's
client is one of its audiences.

In the provider's settings, look for these:

| what | why |
| --- | --- |
| a *confidential* client, with a secret | the page can keep one. A *public* client, without a secret, will do too |
| only the authorization code flow, sometimes called *standard flow* | the page uses no other |
| the address above as its one redirect address | the provider refuses any other |
| a claim **in the ID token** that says who may enroll, such as the user's groups | step 2 reads it. Many providers leave groups out until you add them to the client, or to a scope |

**The page and users' AI apps must see the same user.** The server knows a
user by the claim of `ACTUAL_OIDC_CLAIM` (`sub` by default), here from the ID
token.

- Some providers give each client another `sub` for the same user
  (*pairwise* subject identifiers). Then a user enrolls, and their AI app is
  refused with `unknown-identity`. Have the provider give both clients the
  same, or choose a claim that is.
- If the claim needs a scope of its own, add that to `ACTUAL_ENROLL_SCOPES`
  too.
- A claim that is a list, such as `groups`, can't say who a user is here.

### 2. Choose who may enroll

Say who may enroll, and who is an *admin*, by the values of one claim of
the ID token. An admin can stop users and turn their writes on, on the
page. It may be you alone, or users you trust with that: they needn't have
access to the server.

- `ACTUAL_ENROLL_CLAIM` is the claim, `groups` by default.
- `ACTUAL_ENROLL_ALLOWED` and `ACTUAL_ENROLL_ADMINS` are lists of its values,
  separated by commas, such as `budgets` and `admins`. Both are required, and
  neither can say "everyone".
- With `email`, list addresses. One counts only when the provider says it is
  verified.

An admin may enroll only if the first list has them too.

> [!WARNING]
> Anyone who manages that claim at the provider can add users, and make
> themselves an admin.

### 3. Save the two secrets

Users' Actual keys are encrypted in the database with the sealing key. This
makes it:

```sh
(umask 077; set -C; docker run --rm ghcr.io/carlosrberto/actual-budget-mcp:0.12 enrollment new-key > config/secrets/sealing-key)
```

Then [save the page's client
secret](setup/own-provider.md#save-the-pages-secret), in
`config/secrets/page-client-secret`.

> [!WARNING]
> **Keep a copy of the sealing key somewhere safe, apart from the database's
> backups.** If it is lost, nobody's key can be opened, and everyone has to
> enroll again.

### 4. Set the variables

In `compose.yaml`, under `environment`, beside those of `oidc`:

```yaml
      ACTUAL_ENROLL_SERVER_URL: https://actual.example.com
      ACTUAL_ENROLL_DATABASE: /data/people.sqlite
      ACTUAL_ENROLL_KEY_FILE: /config/secrets/sealing-key
      ACTUAL_ENROLL_CLIENT_ID: enrollment-page
      ACTUAL_ENROLL_CLIENT_SECRET_FILE: /config/secrets/page-client-secret
      ACTUAL_ENROLL_DETAILS_FILE: /config/connection-details.json
      ACTUAL_ENROLL_ALLOWED: budgets
      ACTUAL_ENROLL_ADMINS: admins
```

The database is made at the first start. Keep `/data` between containers, as
the users are there, on a disk of this machine rather than a network share.
[Settings](settings.md) has every variable.

- **Everyone who enrolls uses one Actual server,** the one you name. If its
  address changes, they are refused until they paste a key again: a key is
  sent only to the server it was given for.
- **To stop using the principals file,** set `ACTUAL_PRINCIPALS_FILE: ""`.
- **One server per database.** A second one refuses to start.

### 5. Add the connection details

If your users need to type a client ID or a secret in their AI app, **Connect
an app** can show it to them. Save the details as
`config/connection-details.json`. If they need none, or in the [`oauth`
mode](auth/oauth.md), which refuses to start with it, leave
`ACTUAL_ENROLL_DETAILS_FILE` out.

```json
[
  { "client": "Claude", "label": "Client ID", "value": "claude-web" },
  { "client": "Claude", "label": "Then", "value": "In a new chat, turn on actual in the connectors menu, then sign in.", "note": true },
  { "client": "ChatGPT", "label": "Client ID", "value": "chatgpt" },
  { "client": "ChatGPT", "label": "Client secret", "valueFile": "secrets/chatgpt-client-secret", "secret": true }
]
```

The page shows them, in this order, to enrolled users and users in the
principals file. They come under the server's address, which every app needs.
[Each field](#the-details-file) is explained below. These are the AI apps',
never the page's own.

### 6. Update the reverse proxy

The proxy must pass `/enroll`, and everything under it, to the server, with the
original `Host` and `Origin`. The page answers only by the public address's
name, and only over HTTPS, unless that address is on this machine.

- **If your address has more before `/mcp`,** the proxy removes that part for
  both: `/budget/enroll` goes to the server as `/enroll`.
- **The proxy is also where** to send `Strict-Transport-Security`, and to
  limit how often one address may ask for `/enroll/callback`: the server sees
  only the proxy's. [The guide](setup/sign-in.md#5-set-up-https)
  has the header for Caddy. It has no limit: Caddy needs a plugin for that.

### 7. Start the server and try the page

```sh
docker compose up -d actual-budget-mcp
```

If you are in the principals file, sign in and see **Users** in the menu: you
can't enroll as well. If not, add your own key:

1. Open `https://mcp.example.com/enroll`, and sign in.
2. [Make an API key in Actual](actual-key.md#make-an-api-key-as-yourself),
   with your budget open, and paste it on the page.
3. Pick the budget. If it has end-to-end encryption, type its encryption
   password too. The server opens the budget once, to see that it works.

You should see **You are connected**. **Connect an app**, in the menu, shows
what to type in your AI app. [Connect it](clients/claude-code.md#with-sign-in),
signing in there with the same account, and ask "What are my account
balances?".

## The details file

Each entry has a `label`, and its text in `value` or in `valueFile`. A label,
a value and a client's name are each one line, of at most 2000 characters,
with no control character: the page doesn't keep line breaks, so a value of
two lines would be copied wrong.

| field | what |
| --- | --- |
| `client` | puts the entry in that AI app's box on the page, under its name. Either every entry has one, or none has: without, the page shows one list. A client's entries go one after another; a client named again after another refuses to start |
| `secret` | shows the value only when asked for |
| `note` | shows the value as text to read, such as what to do next in the app, rather than something to copy. A note can't be a secret |
| `valueFile` | instead of `value`: the path of a file that holds the value, relative to the details file's folder unless it starts with `/`. Its final line break is left out |

- **A `valueFile` refuses to start** when it is missing, can't be read, is
  empty, has more than one line or is too long. So does one of the server's
  own secrets: the database, the sealing key, or the page's client secret.
- **With every secret in a `valueFile`,** the details file holds no secret
  itself, and can be kept with the rest of your configuration. Otherwise it is
  as secret as what is in it.
- **All of it is read at start,** so a change needs a restart.

## Moving a user from the principals file

A user who is in the file and also enrolled is refused (`ambiguous-identity`).
Everyone else goes on working, and the log warns at start
(`in-file-and-database`). So, one after the other:

1. Take their entry off the file, and restart the server. They are refused
   from here until step 2.
2. They enroll, with a new key.
3. They delete the old key in Actual, and you delete its file. If their writes
   were on, an admin allows changes again.

## Log events

Each change made on the page is a line `"event":"enroll"`, `"outcome":"ok"`,
with the user's id and a `code`: `enrolled`, `budget-added`, `key-changed`,
`budget-replaced` (their only budget, whose key was for the Actual server
before), `budget-renamed`, `budget-removed` and `left` (also for the last
budget removed) by the user; `disabled`, `enabled`, `removed`, `writes-on`
and `writes-off` by an admin, whose id is in `by`. A line about one budget
has its id in `budget`, never its name.

With [this server's own tokens](auth/oauth.md), a line `"event":"connect"` says
what happened to an app, with the id of the user: `allowed`, `declined` (they
pressed **Don't allow**), `connected`, `renewed`, `disconnected`, `ended` (the app
itself left, or a token or a code was used twice) and, by an admin, `app-added` and `app-removed`. It never names the app.
`apps-ended-not-allowed` is in an `"enroll"` line: someone signed in who is no
longer allowed, and their apps were disconnected.

Each sign-in is a `signed-in`. With [passkeys](setup/passkeys.md), there are also
`first-admin`, `joined` (by an
invitation), `passkey-added`, `passkey-removed`, `codes-made`, `code-used`,
`passkey-created` (by the command's link), `account-linked`, `account-unlinked` and
`sign-in-reset`, by the user; and,
by an admin, `invited`, `invitation-cancelled`, `made-admin`, `no-more-admin` and
`reset-link-made`. No line has a link, a code or a name.

At the start, `"event":"start"` with `database-updated` says the database was
updated to this version's format ([before upgrading](#before-upgrading)).

## Error codes

The page says what to do. The log has a line per refusal, `"event":"enroll"`
with a `code`, and the user's id once they are known:

| `code` | what it means |
| --- | --- |
| `host-not-public` | the page was opened by another name than the public address's, or the proxy doesn't pass the original `Host` |
| `cross-site`, `origin-not-ours`, or `origin-not-allowed` in a `"request"` line | a form that another site sent, or a proxy that changes the `Origin` header |
| `provider-unreachable`, `provider-misconfigured` | as [in `oidc`](troubleshooting.md#with-oidc) |
| `client-refused` | the provider doesn't take the page's client ID or its secret |
| `code-refused` | the provider doesn't take the code: it was used already, or the sign-in took too long |
| `bad-id-token` | the ID token isn't for the page's client, or a clock is wrong |
| `sign-in-not-started` | the sign-in took over 10 minutes, was finished in another browser or twice, or began before a restart. With passkeys, also creating one or confirming who they are; a page left open for about 5 minutes gives one too, as it starts anew |
| `claim-missing`, `email-not-verified` | the ID token doesn't say who they are: check `ACTUAL_OIDC_CLAIM`, and `ACTUAL_ENROLL_SCOPES` |
| `identity-is-a-list` | `ACTUAL_OIDC_CLAIM` is a list, such as `groups`: with the page it must be one user's |
| `identity-not-plain-text` | the claim that says who they are has over 512 characters, or some that can't be printed: use another in `ACTUAL_OIDC_CLAIM` |
| `too-many-sign-ins` | many were signing in at that moment: they try again in a few seconds |
| `passkey-refused` | the passkey isn't one of this server's: it was removed, or was made for another address, or the device didn't check who was using it |
| `passkey-not-made` | the browser's answer wasn't good: they try again |
| `passkey-not-asked` | a page to create a passkey was open for a day, or was from another browser or before a restart: they start again, from the link or the recovery code |
| `link-missing` | the page that a link opens was loaded again without the link: they open the link again |
| `link-cut` | only a part of the link was opened, as when it was on two lines: they copy the whole link. Opening a part doesn't use it up |
| `passkey-not-kept` | the passkey is here already, or they have 10 |
| `link-over` | the link was used, cancelled or is too old, or the admin who made it is no longer one |
| `recovery-code-refused` | nobody here has that code, or it was used |
| `last-passkey`, `last-admin` | the only one can't be removed: add another first |
| `last-way-in` | they have no passkey, so the account at the provider can't be unlinked: they add one first |
| `account-unlinked` | they signed in at the provider with an account that they unlinked, or that a reset disconnected: they use their passkey, and can link it again. If they created no passkey, [reset their sign-in again](#reset-someones-sign-in) |
| `link-has-budgets`, `link-has-apps`, `link-in-use` | the account they were linking is already used here: [why](#link-your-account-at-the-provider) |
| `link-of-another`, `link-disabled`, `link-in-the-file` | the account they were linking is linked to another user, was disabled, or is in the principals file |
| `link-not-allowed` | they came from a provider you had before, whose rule no longer let them in when they last signed in there. To let them in again, remove them in **Users** and invite them |
| `link-not-the-same` | they came from the provider, and were linking another account than the one they came with |
| `already-linked`, `not-linked` | they changed it meanwhile, in another window |
| `linked-and-in-the-file` | the account they signed in with is linked to one here and is in the principals file too: take it out of the file, or have them unlink it |
| `link-damaged` | the row that links their account was changed outside the server, or damaged: they sign in with their passkey or, without one, you reset their sign-in in **Users** |
| `confirm-other-account` | asked to sign in again, they did with another account |
| `sign-in-time-missing` | the provider doesn't say when users sign in (`auth_time`), which [both](auth/oauth.md#have-both) needs to add a passkey or link an account |
| `sign-in-time-old` | the provider brought them back without asking them to sign in: they sign out there, and try again |
| `reset-in-the-file` | their access is set in the principals file: take them out of it first |
| `not-to-yourself` | an admin can't change their own role or reset their own sign-in |
| `no-such-passkey`, `no-such-invitation` | it was removed or used meanwhile: they reload the page |
| `bad-form-token` | the page was open since before they signed in again: they reload it, and do it again |
| `no-such-person` | an admin changed someone who was removed meanwhile |
| `not-allowed` | they aren't in `ACTUAL_ENROLL_ALLOWED`: check the claim, and that the provider puts it **in the ID token** |
| `in-the-file` | they are in the principals file |
| `person-disabled` | an admin stopped them |
| `needs-budget-name`, `same-budget-name`, `bad-budget-name` | adding a second budget needs a name for each, unique among theirs, of one line and up to 50 characters |
| `no-such-budget` | the budget they changed was removed meanwhile, in another window |
| `key-refused`, `budget-not-there`, `wrong-encryption-password` | what they gave doesn't open the budget |
| `actual-unreachable`, `actual-too-slow` | check `ACTUAL_ENROLL_SERVER_URL`, from this server |
| `row-broken`, `seal-broken`, `person-damaged` | the user's row, or one of their budgets', was changed outside the server, or damaged: remove them, and they enroll again |
| `enrollment-unreadable` | the database can't be read or written: check its folder, and the disk |

For their AI app's requests, the codes are those [of
`oidc`](troubleshooting.md#with-oidc), and for users of the page also
`person-disabled`, `server-changed` (they must paste a key again),
`seal-broken` and, as a `503`, `enrollment-unreadable`.
