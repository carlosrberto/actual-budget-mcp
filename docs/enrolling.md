# A page where people enroll themselves

An optional part of the server in the [`oidc`](auth/oidc.md) mode. Someone
opens a page of yours in a browser, signs in, pastes their Actual API key and
picks a budget; from then on their AI client reads it, with no restart. They
can add more budgets the same way, and their client then names one in each
call. You
say who may, and never see their key on its way.

Without it, whoever runs the server collects each person's key and writes
their entry in the
[principals file](principals.md). The two work
side by side.

- [If you were told to enroll](#enrolling), and [several budgets](#several-budgets)
- [Set it up](#set-it-up), for whoever runs the server
- [Stopping someone, and allowing changes](#what-an-admin-does)
- [Before upgrading](#before-upgrading), [backups](#backing-up) and
  [changing the sealing key](#changing-the-sealing-key)

## Enrolling

You need the address you were given, ending in `/enroll`, and an account at
the provider it signs you in at.

1. **Open it and sign in.** If it says you can't enroll with that account,
   ask the server admin to let you in, or sign out and use another.
2. **Make an API key** in Actual, signed in as yourself, for the one budget
   you want your AI client to read
   ([how](actual-key.md#make-an-api-key-as-yourself)). Paste it.
3. **Pick the budget.** If it has end-to-end encryption, type its encryption
   password too. The server opens it once, to see that it works.
4. **Connect your AI client** with what the page then shows: the server's
   address, and whatever else you have to type. Your client's page says where:
   [Claude Code](clients/claude-code.md#over-http-signing-in),
   [claude.ai and the Claude apps](clients/claude.md#signing-in-with-oauth),
   [ChatGPT](clients/chatgpt.md).

Come back to the same page to add a budget, give one a new key, rename or
remove one, or remove them all. Each takes effect at your client's next
question. After a new key, delete the old one
[in Actual](actual-key.md#what-to-know-about-the-key).

**Your client can only read,** until an admin of the server lets it change a
budget; the page says which it is for each. A budget you add starts read-only.
Giving a budget a new key keeps what it had. You are signed out of the page
after 15 minutes without using it, and after an hour in any case; your AI
client isn't.

### Several budgets

Actual makes a key for the budget that is open, so each budget needs a key of
its own: open the other budget in Actual, make a key there, and paste it on
the page. The budgets the key opens are listed, each with a button: one you
have already gets the new key; another is added beside yours. A key that opens
more than one stays on the page for ten minutes, so you can add the others
without pasting it again; a budget that has it is no longer offered.

- **Each needs a name** once you have two: what your AI client calls it, up to
  50 characters on one line. The page asks for both when you add the second,
  and calls the first "First budget" unless you type another. Only you and
  your AI client see the names; the log and the admins have an id instead.
  Naming the first stops what your client was doing in it right then: ask
  again if something was under way.
- **Your AI client then says which budget** each question is about. It is told
  the names, and `list_budgets` gives them; a question that names none is
  refused, never answered from one of them. A chat that was already open may
  need to start again to see the names.
- **Renaming one** takes effect at once: the old name is refused, with the
  names there are.
- **Removing one** stops what your client was doing in it at once, and nothing
  in the others. With one budget left, your client names none again, and a
  chat that was already open may need to start again.
- **If the server moves to another Actual server,** the page asks for a key
  from there. With one budget, pick yours there: it takes the place of the one
  you had, keeps its name, and starts read-only, until an admin turns write
  tools on again. With several, the page names those whose key is for the old
  server: give each a key from the new one, or remove it. Your client is
  refused until then.
- **Write tools are turned on for each budget alone,** by an admin. Your page
  shows each budget's id, `b-` and 12 characters, to tell them which.

## Set it up

First set up [`oidc`](auth/oidc.md#set-it-up), its address and its client for
people's AI clients included. Then:

**1. Make another client at the provider, for the page alone.** It uses the
authorization code flow with PKCE (`S256`). Its redirect address is the
server's, with `/enroll/callback` in place of `/mcp`:

```
https://mcp.example.com/enroll/callback
```

Don't use the clients' own: the server refuses to start if the page's is one
of its audiences, since what the page gets when someone signs in would then
open their budget.

| provider | the client | who may, below |
| --- | --- | --- |
| Keycloak | **Client authentication** on, which gives it a secret; only **Standard flow**; the address above as the one **Valid redirect URI**. In its dedicated scope, a mapper of type **Group Membership**: claim name `groups`, **Full group path** off, **Add to ID token** on | `groups`, the default |
| Dex | an entry of `staticClients` with the address in `redirectURIs`, and a `secret`, or `public: true` without one | `groups` if your connector gives them, with `groups` added to the scopes; else `email` |
| another | the same: one redirect address, and a secret if it can keep one | any claim of its ID token |

> **What was tried,** in this project's tests: Keycloak 26.8.4 with a secret
> and `groups`, and Dex 2.46.1 with a public client and `email`.

**The page and people's AI clients must see the same person.** The server
knows someone by the claim of `ACTUAL_OIDC_CLAIM` (`sub` by default), here from
the ID token. Some providers give each client another `sub` for the same person
(*pairwise* subject identifiers): then someone enrolls, and their AI client is
refused with `unknown-identity`. Have the provider give both clients the same,
or choose a claim that is. If the claim needs a scope, as Dex's
`/federated_claims/user_id` does, add it to `ACTUAL_ENROLL_SCOPES` too.
A claim that is a list, such as `groups`, can't say who a person is here.

**2. Choose who may enroll,** and who is an admin: values of one claim of the
ID token.

- `ACTUAL_ENROLL_CLAIM` is the claim, `groups` by default.
- `ACTUAL_ENROLL_ALLOWED` and `ACTUAL_ENROLL_ADMINS` are lists of its values,
  separated by commas. Both are required, and neither has a way to say
  "everyone".
- With `email`, list addresses. One counts only when the provider says it is
  verified.

An admin may enroll only if the first list has them too. **Whoever manages
that claim at the provider** can add people, and make themselves an admin.

**3. Make the sealing key.** People's Actual keys are encrypted in the
database with it. Keep it out of the database's folder: the server refuses to
start otherwise.

```sh
files="$HOME/actual-budget-mcp-files"
mkdir -p -m 700 "$files/enrolled"
(umask 077; "$(node -p process.execPath)" dist/index.js enrollment new-key > "$files/secrets/sealing-key")
```

**Keep a copy of it somewhere safe, apart from the database's backups.** If it
is lost, nobody's key can be opened, and everyone has to enroll again.

**4. Set the variables,** besides those of `oidc`:

```sh
export ACTUAL_ENROLL_DATABASE="$files/enrolled/people.sqlite"
export ACTUAL_ENROLL_KEY_FILE="$files/secrets/sealing-key"
export ACTUAL_ENROLL_SERVER_URL=https://actual.example.com
export ACTUAL_ENROLL_CLIENT_ID=enrollment-page
export ACTUAL_ENROLL_CLIENT_SECRET_FILE="$files/secrets/page-client-secret"
export ACTUAL_ENROLL_ALLOWED=budgets
export ACTUAL_ENROLL_ADMINS=admins
```

The database is made at the first start. Its folder must exist, on a disk of
this machine rather than a network share, and writable by the server alone.
All the variables are in [Settings](settings.md).

- **Everyone who enrolls uses one Actual server,** the one you name. If its
  address changes, they are refused until they paste a key again: a key is
  sent only to the server it was given for.
- **You may leave out the principals file,** or keep it. In the container, set
  `ACTUAL_PRINCIPALS_FILE` to nothing to leave it out.
- **One server per database.** A second one refuses to start.

**5. Say what people must type in their AI client,** if they must: a client ID
and secret, when the provider doesn't register clients by itself. Put them in
a file, and name it in `ACTUAL_ENROLL_DETAILS_FILE`. The page shows them, in
this order, to whoever is enrolled or in the principals file, under the
server's address, which every client needs.

```json
[
  { "client": "Claude", "label": "Client ID", "value": "claude-web" },
  { "client": "Claude", "label": "Then", "value": "In a new chat, turn on actual in the connectors menu, then sign in.", "note": true },
  { "client": "ChatGPT", "label": "Client ID", "value": "chatgpt" },
  { "client": "ChatGPT", "label": "Client secret", "valueFile": "/etc/actual-mcp/secrets/chatgpt-client-secret", "secret": true }
]
```

Each entry has a `label`, and its text in `value` or, for a secret, in a file
of its own named by `valueFile`. A label, a value and a client's name are each
one line, of at most 2000 characters, with no control character: the page
doesn't keep line breaks, so a value of two lines would be copied wrong.

- **`client`** puts the entry in that AI client's box on the page, under the
  client's name. Either every entry has one, or none has: without, the page
  shows one list. A client's entries go one after another; a client named
  again after another refuses to start.
- **`secret`** shows the value only when asked for.
- **`note`** shows the value as text to read, such as what to do next in the
  client, rather than something to copy. A note can't be a secret.
- **`valueFile`**, instead of `value`: the path of a file that holds the value,
  relative to the details file's folder unless it starts with `/`. It is read
  at start, without its final line break. A file that is missing, can't be
  read, is empty, has more than one line or is too long refuses to start, as
  does one of the server's own secrets: the database, the sealing key, or the
  page's client secret.

These are the AI clients', never the page's own. With every secret in a
`valueFile`, the details file holds no secret itself and can be kept with the
rest of your configuration; otherwise it is as secret as what is in it. All of
it is read at start.

**6. Have the reverse proxy pass `/enroll`,** and all under it, to the server,
with the original `Host`. If your address has more before `/mcp`, the proxy
takes the same away from both: `/budget/enroll` goes to the server as
`/enroll`. The page answers only by the public address's name, and only over
HTTPS, unless that address is on this machine. The proxy is also where to
send `Strict-Transport-Security`, and to limit how often one address may ask
for `/enroll/callback`: the server sees only the proxy's.

**7. Start the server, and enroll yourself** at
`https://mcp.example.com/enroll`.

### In the container

With the [compose file](container.md), and
`config/` and `data/` as there:

```sh
image=ghcr.io/carlosrberto/actual-budget-mcp:0.7
(umask 077; docker run --rm "$image" enrollment new-key > config/secrets/sealing-key)
```

```yaml
    environment:
      ACTUAL_ENROLL_DATABASE: /data/people.sqlite
      ACTUAL_ENROLL_KEY_FILE: /config/secrets/sealing-key
      ACTUAL_ENROLL_CLIENT_SECRET_FILE: /config/secrets/page-client-secret
      # No principals file; leave this out to keep yours.
      ACTUAL_PRINCIPALS_FILE: ""
```

and the others as above. `/data` must be kept between containers: the people
are there.

## What happens when someone enrolls

```mermaid
sequenceDiagram
    actor P as a person's browser
    participant S as the main process
    participant O as the OAuth provider
    participant W as a worker
    participant A as Actual server
    P->>S: sign in
    S-->>P: to the provider, with what to check<br/>later sealed in a cookie
    P->>O: signs in
    O-->>P: back to the page, with a code
    P->>S: the code
    S->>O: the code, and the PKCE proof
    O-->>S: an ID token
    Note over S: Is it signed, for the page, and for this sign-in?<br/>Is it one person? May they enroll?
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
    Note over S: Encrypts the key for this person's row,<br/>and only now writes it
    S-->>P: connected, and what to type in the AI client
```

- **Nothing is stored until the budget has opened.** Until then the pasted key
  is in memory, for 10 minutes at most, and it is never sent back to the
  browser.
- **A person can have 5 keys checked in 10 minutes,** one at a time.
- **The page runs no script,** and every change is a form that only the page
  itself can send.

Why it is built this way: decisions
[0020](decisions/0020-enrolled-people-in-node-sqlite.md) to
[0027](decisions/0027-connection-details-are-a-list.md), and
[0031](decisions/0031-connection-details-by-client-and-from-files.md).

## What an admin does

Admins have a **People** link on the page. It lists who enrolled: the name the
provider gives, their id (the one in the server's log), whether they are
disabled, each of their budgets by its id in the log, whether write tools are
on in each, and since when. It never shows a key, a budget's name or a Sync
ID. People of the principals file are listed by id, and changed there.

| button | what it does |
| --- | --- |
| Disable | stops the person at once, their AI client included. They can't enroll again until enabled, though they can remove their key |
| Enable | lets them back in, with the key they had. If they removed it, they enroll again |
| Enable write tools, Disable write tools | turns [writes](writes.md) on or off in one of their budgets, and stops only what runs in that one. Every budget added starts with them off |
| Remove | deletes them and their key. If they are still allowed to enroll, they may come back |

A question being answered is cut short. A change being made may be saved or
not (`write-unconfirmed`).

**Taking someone out of the group at the provider doesn't stop them.** Who may
enroll is asked when they sign in to the page, not at each question from their
AI client. **To stop someone, disable them.** If they are leaving:

1. Disable or remove them on the page.
2. Take them out of the group, or remove them at the provider.
3. They [revoke the key in Actual](actual-key.md#what-to-know-about-the-key).

An admin who signed in stays one until that session ends, an hour at most,
whatever changes at the provider.

## Moving someone from the principals file

Someone found in both is refused (`ambiguous-identity`), and so is only them;
the log warns at start. So, one after the other:

1. Take their entry off the file, and restart the server. They are refused
   from here until step 2.
2. They enroll, with a new key.
3. They delete the old key in Actual, and you delete its file. If their writes
   were on, an admin allows changes again.

## Before upgrading

**Back the database up first** ([below](#backing-up)). A new version may
update the database when it starts, and says so in the log, with the versions
before and after (`"code":"database-updated"`). An older version refuses the
file from then on, so the only way back to it is the backup made before,
which also undoes every change made on the page since. A database made by
0.7.0 is updated by the first version where people have several budgets.

If the log also says `database-not-compacted`, the update is done and the
file works; making it smaller needs free room for a copy of it, and is tried
again at no later start.

## Backing up

While the server runs, with `ACTUAL_ENROLL_DATABASE` set as the server has it:

```sh
"$(node -p process.execPath)" dist/index.js enrollment backup "$files/people-backup.sqlite"
```

In the container:

```sh
docker exec actual-budget-mcp node dist/index.js enrollment backup /data/people-backup.sqlite
```

It writes a new file, and refuses a path that has one, or that is in the
sealing key's folder. The copy is checked, and removed if it came out damaged.
Don't copy the database yourself while the server runs: it may be in the middle
of a change.

**The keys in it are encrypted,** but it says who is enrolled, with their Sync
IDs and the names they gave their budgets. With the sealing key beside it, it
is everyone's budgets, so **keep the two apart.**

**To restore,** stop the server, put the backup in the database's place, as
the same user, with the sealing key it was made under among the lines of the
key file, and start it. Give the file mode `600`, and if there is a
`people.sqlite-journal` beside it, delete that first: it belongs to the
database you replaced, and would be written into this one. Whoever was
disabled or removed after the backup is back as they were, and so is every
budget added, renamed or removed since: look at the People list. A backup made
by an older version is updated when the server starts on it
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
with the person's id and a `code`: `enrolled`, `budget-added`, `key-changed`,
`budget-replaced` (their only budget, whose key was for the Actual server
before), `budget-renamed`, `budget-removed` and `left` (also for the last
budget removed) by the person; `disabled`, `enabled`, `removed`, `writes-on`
and `writes-off` by an admin, whose id is in `by`. A line about one budget
has its id in `budget`, never its name.

At the start, `"event":"start"` with `database-updated` says the database was
updated to this version's format ([before upgrading](#before-upgrading)).

## When it refuses

The page says what to do. The log has a line per refusal, `"event":"enroll"`
with a `code`, and the person's id once they are known:

| `code` | what it means |
| --- | --- |
| `host-not-public` | the page was opened by another name than the public address's, or the proxy doesn't pass the original `Host` |
| `cross-site`, `origin-not-ours`, or `origin-not-allowed` in a `"request"` line | a form that another site sent, or a proxy that changes the `Origin` header |
| `provider-unreachable`, `provider-misconfigured` | as [in `oidc`](auth/oidc.md#when-it-refuses) |
| `client-refused` | the provider doesn't take the page's client ID or its secret |
| `code-refused` | the provider doesn't take the code: it was used already, or the sign-in took too long |
| `bad-id-token` | the ID token isn't for the page's client, or a clock is wrong |
| `sign-in-not-started` | the sign-in took over 10 minutes, was finished in another browser or twice, or began before a restart |
| `claim-missing`, `email-not-verified` | the ID token doesn't say who they are: check `ACTUAL_OIDC_CLAIM`, and `ACTUAL_ENROLL_SCOPES` |
| `identity-is-a-list` | `ACTUAL_OIDC_CLAIM` is a list, such as `groups`: with the page it must be one person's |
| `identity-not-plain-text` | the claim that says who they are has over 512 characters, or some that can't be printed: use another in `ACTUAL_OIDC_CLAIM` |
| `not-allowed` | they aren't in `ACTUAL_ENROLL_ALLOWED`: check the claim, and that the provider puts it **in the ID token** |
| `in-the-file` | they are in the principals file |
| `person-disabled` | an admin stopped them |
| `needs-budget-name`, `same-budget-name`, `bad-budget-name` | adding a second budget needs a name for each, unique among theirs, of one line and up to 50 characters |
| `no-such-budget` | the budget they changed was removed meanwhile, in another window |
| `key-refused`, `budget-not-there`, `wrong-encryption-password` | what they gave doesn't open the budget |
| `actual-unreachable`, `actual-too-slow` | check `ACTUAL_ENROLL_SERVER_URL`, from this server |
| `row-broken`, `seal-broken`, `person-damaged` | the person's row, or one of their budgets', was changed outside the server, or damaged: remove them, and they enroll again |
| `enrollment-unreadable` | the database can't be read or written: check its folder, and the disk |

For their AI client's requests, the codes are those
[of `oidc`](auth/oidc.md#when-it-refuses), and for people of the page also
`person-disabled`, `server-changed` (they must paste a key again), `seal-broken`
and, as a `503`, `enrollment-unreadable`.
