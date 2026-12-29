# Let users add their own key

**To invite someone,** follow the end of your guide: [with access
tokens](setup/tokens.md#invite-someone), or [with
sign-in](setup/sign-in.md#invite-someone). This page is another way, for
sign-in only.

With sign-in, the people you invite can add their own Actual API key on a page
of your server, instead of giving it to you. They sign in there, paste the key
and pick a budget. From then on their AI app reads it, with no restart. You
choose who may use the page.

You need this only if you invite others, and don't want to handle their keys.
Doing it is called *enrolling* here, and in the settings.

Without it, you collect each user's key and write their entry in the
[principals file](principals.md). The two work side by side, so you can stay
in the file yourself.

**To set it up from the start,** with the container and an example provider,
follow [the guide](setup/sign-in.md#let-users-add-their-own-key). The steps
below are for a server without a container, or a provider of your own.

- [Set it up](#set-it-up)
- [Invite your users](#invite-your-users), and [what they can do
  later](#what-your-users-can-do-later)
- [Stop a user, and allow changes](#what-a-page-admin-does)
- [Before upgrading](#before-upgrading), [backups](#backing-up) and
  [changing the sealing key](#changing-the-sealing-key)
- [When it refuses](#when-it-refuses)

## Set it up

First set up [sign-in](auth/oidc.md), with the server's address and the clients
for users' AI apps. Then:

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

Say who may enroll, and who is a *page admin*, by the values of one claim of
the ID token. A page admin can stop users and turn their writes on, on the
page. It may be you alone, or users you trust with that: they needn't have
access to the server.

- `ACTUAL_ENROLL_CLAIM` is the claim, `groups` by default.
- `ACTUAL_ENROLL_ALLOWED` and `ACTUAL_ENROLL_ADMINS` are lists of its values,
  separated by commas, such as `budgets` and `admins`. Both are required, and
  neither has a way to say "everyone".
- With `email`, list addresses. One counts only when the provider says it is
  verified.

A page admin may enroll only if the first list has them too.

> [!WARNING]
> Whoever manages that claim at the provider can add users, and make
> themselves a page admin.

### 3. Make the sealing key

Users' Actual keys are encrypted in the database with it. Keep it out of the
database's folder: the server refuses to start otherwise. This makes both
folders, and the key:

```sh
files="$HOME/actual-budget-mcp-files"
mkdir -p "$files/config/secrets" "$files/data"
chmod 700 "$files" "$files/config" "$files/config/secrets" "$files/data"
(umask 077; set -C; "$(node -p process.execPath)" dist/index.js enrollment new-key > "$files/config/secrets/sealing-key")
```

> [!WARNING]
> **Keep a copy of it somewhere safe, apart from the database's backups.** If
> it is lost, nobody's key can be opened, and everyone has to enroll again.

### 4. Set the variables

Besides those of `oidc`:

```sh
export ACTUAL_ENROLL_DATABASE="$files/data/people.sqlite"
export ACTUAL_ENROLL_KEY_FILE="$files/config/secrets/sealing-key"
export ACTUAL_ENROLL_SERVER_URL=https://actual.example.com
export ACTUAL_ENROLL_CLIENT_ID=enrollment-page
export ACTUAL_ENROLL_CLIENT_SECRET_FILE="$files/config/secrets/page-client-secret"
export ACTUAL_ENROLL_ALLOWED=budgets
export ACTUAL_ENROLL_ADMINS=admins
```

The database is made at the first start, in the folder that step 3 made. That
has to be on a disk of this machine rather than a network share, and only the
server may be able to write there. [Settings](settings.md) has every variable.

- **Everyone who enrolls uses one Actual server,** the one you name. If its
  address changes, they are refused until they paste a key again: a key is
  sent only to the server it was given for.
- **You may leave out the principals file,** or keep it.
- **One server per database.** A second one refuses to start.

### 5. Say what users type in their AI app

Only if they must type something: a client ID, and perhaps a secret, when the
provider doesn't register apps by itself. Put it in a file, and name the file
in `ACTUAL_ENROLL_DETAILS_FILE`:

```json
[
  { "client": "Claude", "label": "Client ID", "value": "claude-web" },
  { "client": "Claude", "label": "Then", "value": "In a new chat, turn on actual in the connectors menu, then sign in.", "note": true },
  { "client": "ChatGPT", "label": "Client ID", "value": "chatgpt" },
  { "client": "ChatGPT", "label": "Client secret", "valueFile": "/etc/actual-mcp/secrets/chatgpt-client-secret", "secret": true }
]
```

The page shows them, in this order, to whoever is enrolled or in the
principals file. They come under the server's address, which every app needs.
[Each field](#the-details-file) is explained below. These are the AI apps',
never the page's own.

### 6. Have the reverse proxy pass `/enroll`

It passes `/enroll`, and all under it, to the server, with the original `Host`
and `Origin`. The page answers only by the public address's name, and only
over HTTPS, unless that address is on this machine.

- **If your address has more before `/mcp`,** the proxy takes the same away
  from both: `/budget/enroll` goes to the server as `/enroll`.
- **The proxy is also where** to send `Strict-Transport-Security`, and to
  limit how often one address may ask for `/enroll/callback`: the server sees
  only the proxy's. [The guide](setup/sign-in.md#let-users-add-their-own-key)
  has the header for Caddy. It has no limit: Caddy needs a plugin for that.

### 7. Start the server, and try the page

If you are in the principals file, sign in and see the link **People**: you
can't enroll as well. If not, add your own key:

1. Open `https://mcp.example.com/enroll`, and sign in.
2. [Make an API key in Actual](actual-key.md#make-an-api-key-as-yourself),
   with your budget open, and paste it on the page.
3. Pick the budget. If it has end-to-end encryption, type its encryption
   password too. The server opens the budget once, to see that it works.

You should see **You are connected**, and under it what to type in your AI
app. [Connect it](clients/claude-code.md#with-sign-in), signing in
there with the same account, and ask "What are my account balances?".

### In the container

The same, with the paths as the container sees them, under `environment` in
`compose.yaml`:

```yaml
      ACTUAL_ENROLL_DATABASE: /data/people.sqlite
      ACTUAL_ENROLL_KEY_FILE: /config/secrets/sealing-key
      ACTUAL_ENROLL_CLIENT_SECRET_FILE: /config/secrets/page-client-secret
      # No principals file; leave this out to keep yours.
      ACTUAL_PRINCIPALS_FILE: ""
```

and the others as in step 4. This makes the sealing key:

```sh
(umask 077; set -C; docker run --rm ghcr.io/carlosrberto/actual-budget-mcp:0.8 enrollment new-key > config/secrets/sealing-key)
```

`/data` must be kept between containers: the users are there.

## Invite your users

Make each one's account at the sign-in provider first, and let it enroll: in
the guide, that is the group `budgets`. Then send them this, with your
address:

```text
I run a server that lets an AI app answer questions about your budget.

1. In Actual, open your own budget. In Settings, General, Security, API keys,
   choose Add key, and copy the key.
2. Open https://mcp.example.com/enroll and sign in with your account there.
   Paste the key on that page, and nowhere else. Then pick your budget.
3. The page then says what to add to your AI app. Sign in there with the same
   account.

I run the server, so I could read and change your budget: do this only if you are
fine with that. What the app reads also goes to the company behind it.
```

> [!IMPORTANT]
> **You can read and change the budgets on your server,** as it holds their
> keys. Users should enroll only if they trust you with that.
> [Privacy](privacy.md) says who sees what.

## What your users can do later

All of it on the same page, and it takes effect at their app's next question:

- **Give a budget a new key.** It keeps what the budget had, write tools
  included. They then delete the old key [in
  Actual](actual-key.md#what-to-know-about-the-key).
- **Remove one budget, or all.** It stops at once what their app was doing in
  it, and nothing in the others.
- **Add another budget.** Actual makes a key for the budget that is open, so
  each needs a key of its own. The page lists the budgets that a key opens,
  each with a button. A key that opens more than one stays on the page for ten
  minutes, to add the others without pasting it again.

**With two budgets, each needs a name,** such as "Household" and "Shop", in up
to 50 characters. The page asks for both when they add the second, and calls
the first "First budget" unless they type another. Then:

- **They say the name in each question:** "in Household, what's left for
  groceries?" A question that names none is refused, never answered from one
  of them. A chat that was open before may need to start again to see the
  names.
- **Only they and their AI app see the names.** You see an id instead, in the
  log and in the list of users: `b-` and 12 characters, which the page shows
  them too.
- **Renaming one takes effect at once.** The old name is refused, and their
  app is told the names there are.
- **Naming the first budget** also stops what their app was doing in it right
  then. They ask again if something was under way.
- **With one budget left,** they don't have to name it any more.

**A budget they add starts read-only,** until a page admin turns write tools
on for it.

**The page signs them out** after 15 minutes without using it, and after an
hour in any case. Their AI app stays signed in.

**If you move to another Actual server,** the page asks them for a key from
there, and their app is refused until they give it. With one budget, the one
they pick takes its place, keeps its name, and starts read-only again. With
several, the page names those whose key is for the old server: they give each
a new key, or remove it.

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

## What happens when a user enrolls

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
- **The page runs no script,** and every change is a form that only the page
  itself can send.

Why it is built this way: decisions
[0020](decisions/0020-enrolled-people-in-node-sqlite.md) to
[0027](decisions/0027-connection-details-are-a-list.md), and
[0031](decisions/0031-connection-details-by-client-and-from-files.md).

## What a page admin does

Page admins have a **People** link on the page. It lists who enrolled: the
name the provider gives, their id (the one in the server's log), whether they
are disabled, each of their budgets by its id in the log, whether write tools
are on in each, and since when. It never shows a key, a budget's name or a
Sync ID. Users of the principals file are listed by id, and changed there.

| button | what it does |
| --- | --- |
| Disable | stops the user at once, their AI app included. They can't enroll again until enabled, though they can remove their key |
| Enable | lets them back in, with the key they had. If they removed it, they enroll again |
| Enable write tools, Disable write tools | turns [writes](writes.md) on or off in one of their budgets, and stops only what runs in that one. Every budget added starts with them off |
| Remove | deletes them and their key. If they are still allowed to enroll, they may come back |

A question being answered is cut short. A change being made may be saved or
not (`write-unconfirmed`).

> [!WARNING]
> **Taking a user out of the group at the provider doesn't stop them.** Who
> may enroll is asked when they sign in to the page, not at each question from
> their AI app. To stop a user, disable them.

If they are leaving:

1. Disable or remove them on the page.
2. Take them out of the group, or remove them at the provider.
3. They [revoke the key in Actual](actual-key.md#what-to-know-about-the-key).

A page admin who signed in stays one until that session ends, an hour at most,
whatever changes at the provider.

## Moving a user from the principals file

A user who is in the file and also enrolled is refused (`ambiguous-identity`).
Everyone else goes on working, and the log warns at start
(`in-file-and-database`). So, one after the other:

1. Take their entry off the file, and restart the server. They are refused
   from here until step 2.
2. They enroll, with a new key.
3. They delete the old key in Actual, and you delete its file. If their writes
   were on, a page admin allows changes again.

## Before upgrading

**Back the database up first** ([below](#backing-up)). A new version may
update the database when it starts, and says so in the log, with the versions
before and after (`"code":"database-updated"`). An older version refuses the
file from then on, so the only way back to it is the backup made before,
which also undoes every change made on the page since. 0.8.0, for example,
updates the database of 0.7.0.

If the log also says `database-not-compacted`, the update is done and the
file works; making it smaller needs free room for a copy of it, and is tried
again at no later start.

## Backing up

While the server runs, with `ACTUAL_ENROLL_DATABASE` set as the server has it:

```sh
"$(node -p process.execPath)" dist/index.js enrollment backup "$files/data/people-backup.sqlite"
```

In the container:

```sh
docker compose exec -T actual-budget-mcp \
  node dist/index.js enrollment backup /data/people-backup.sqlite
```

It writes a new file, and refuses a path that has one, or that is in the
sealing key's folder. The copy is checked, and removed if it came out damaged.
Don't copy the database yourself while the server runs: it may be in the middle
of a change.

**The keys in it are encrypted,** but it says who is enrolled, with their Sync
IDs and the names they gave their budgets. With the sealing key beside it, it
is everyone's budgets, so **keep the two apart.**

### Restore one

1. Stop the server.
2. If there is a `people.sqlite-journal` beside the database, delete it. It
   belongs to the database you are replacing, and would be written into this
   one.
3. Put the backup in the database's place, owned by the same account, with
   mode `600`.
4. See that the sealing key it was made under is among the lines of the key
   file.
5. Start the server.
6. Look at the People list. Whoever was disabled or removed after the backup
   is back as they were, and so is every budget added, renamed or removed
   since.

A backup made by an older version is updated when the server starts on it
([before upgrading](#before-upgrading)).

## Changing the sealing key

If it may have been seen, or once in a while. The file has one key a line: the
first encrypts, all of them decrypt.

1. Make a new one with `enrollment new-key`, and put it as the **first line**,
   above the old.
2. Restart. Before it serves anyone, the server encrypts every key of every
   budget again with the new one.
3. Take the old line out, and restart again. Backups made before need the old
   key: keep it with nothing else, or make a new backup and delete them.

If the old line goes too early, the server refuses to start and says so; put
it back. If someone may have had the database **and** the sealing key, changing
it isn't enough: everyone has to revoke their key in Actual.

## In the log

Each change made on the page is a line `"event":"enroll"`, `"outcome":"ok"`,
with the user's id and a `code`: `enrolled`, `budget-added`, `key-changed`,
`budget-replaced` (their only budget, whose key was for the Actual server
before), `budget-renamed`, `budget-removed` and `left` (also for the last
budget removed) by the user; `disabled`, `enabled`, `removed`, `writes-on`
and `writes-off` by a page admin, whose id is in `by`. A line about one budget
has its id in `budget`, never its name.

At the start, `"event":"start"` with `database-updated` says the database was
updated to this version's format ([before upgrading](#before-upgrading)).

## When it refuses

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
| `sign-in-not-started` | the sign-in took over 10 minutes, was finished in another browser or twice, or began before a restart |
| `claim-missing`, `email-not-verified` | the ID token doesn't say who they are: check `ACTUAL_OIDC_CLAIM`, and `ACTUAL_ENROLL_SCOPES` |
| `identity-is-a-list` | `ACTUAL_OIDC_CLAIM` is a list, such as `groups`: with the page it must be one user's |
| `identity-not-plain-text` | the claim that says who they are has over 512 characters, or some that can't be printed: use another in `ACTUAL_OIDC_CLAIM` |
| `too-many-sign-ins` | many were signing in at that moment: they try again in a few seconds |
| `bad-form-token` | the page was open since before they signed in again: they reload it, and do it again |
| `no-such-person` | a page admin changed someone who was removed meanwhile |
| `not-allowed` | they aren't in `ACTUAL_ENROLL_ALLOWED`: check the claim, and that the provider puts it **in the ID token** |
| `in-the-file` | they are in the principals file |
| `person-disabled` | a page admin stopped them |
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
