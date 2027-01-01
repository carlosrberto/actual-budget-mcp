# How it works

How a question travels from your AI app to Actual and back. You don't need
this page to set up or use the server. In short:

1. Your app sends the question's tool call, with your token if it is over HTTP.
2. The server identifies you, or refuses the call.
3. It starts a separate process for you, which downloads your budget with your
   Actual key.
4. That process answers, deletes its copy and ends.

The words used here: a *tool* is one thing the server can do, such as
`list_accounts`; a *principal* is a user the server answers to; a *worker*
is that separate process. What each part is, in the code, is in
[AGENTS.md](../AGENTS.md#layout) and in the `README.md` of each folder of
`src/`.

## Request layers

```mermaid
flowchart TD
    C([your AI app])
    subgraph main [the server's main process]
        T1["transport: stdio"]
        T2["transport: HTTP<br/>is it for this server, and for /mcp?"]
        A["auth<br/>whose token is it?"]
        P["principals<br/>is this user served?"]
        E["enrollment, if turned on<br/>the page where users enroll"]
        K["passkeys, if users sign in here<br/>their accounts"]
        O["connections, in the oauth mode<br/>gives AI apps their tokens"]
        M["tools, over this user's budget only"]
        Q["this user's queue<br/>one read or change at a time"]
    end
    subgraph worker [a worker process, for one user, and one read or change]
        L["Actual adapter<br/>the only code that uses Actual's library"]
    end
    B[(Actual server)]
    C -- "over HTTP" --> T2
    C -- "over stdio" --> T1
    T2 --> A
    BR([a user's browser]) -- "/enroll" --> T2
    T2 -- "/enroll" --> E
    T2 -- "/authorize, /token, /revoke" --> O
    E -- "whose passkey is it?" --> K
    E -- "this user allows this app" --> O
    O -- "is the app still connected?<br/>asked at each request" --> A
    E -- "who enrolled, asked at each request" --> P
    A -- "a user's name" --> P
    P --> M
    T1 -- "the user was chosen at start" --> M
    M --> Q --> L
    L -- "with this user's key" --> B
```

- **Transport** speaks MCP, and knows nothing about users.
- **Auth** turns a request into a user's name or a refusal, and knows nothing
  about Actual. Over stdio there is no request to recognise: the settings name
  the user, and the server checks at start that they are in the principals
  file. How it recognises one is the auth mode: a token's hash in a file
  ([drawn here](auth/tokens.md#how-a-request-is-handled)), a provider's
  signature ([drawn here](auth/oidc.md#how-a-connection-works)), or this server's own
  ([drawn here](auth/oauth.md#how-a-connection-works)).
- **Principals** turns the name into that user's own source of budget reads,
  or refuses it. A user with [several budgets](#a-user-with-several-budgets)
  has a source for each.
- **Enrollment** is there only when [the page](enrolling.md) is turned on. It
  keeps the users who enroll in a database, beside those of the principals
  file, and knows nothing about MCP. A user found in both is refused. When a
  user changes something, or an admin stops them, what they have running is
  stopped, and their next request finds them as they are now. To check a key
  or a budget it starts a worker too, as below
  ([drawn here](enrolling.md#how-enrollment-works)).
- **Connections** is there only with the [`oauth`](auth/oauth.md) mode, where
  this server gives AI apps its own tokens. It answers `/authorize`, `/token` and
  `/revoke`, and keeps which app each user connected, in the same database. It is
  told who a user is, and never how they signed in ([drawn
  here](auth/oauth.md#how-a-connection-works)).
- **Passkeys** is there only where users [sign in to this server
  itself](setup/passkeys.md). It keeps their accounts, passkeys, recovery codes
  and links in the same database, and knows nothing about budgets or apps. With [a
  provider too](auth/oauth.md#have-both), it also keeps which account at the
  provider opens each one. The enrollment page asks it who signed in.
- **Tools** get that one source. Those that change a budget exist only
  for a user whose writes are on. They can't name another user, or ask
  who is calling.
- **The adapter** runs only in a worker process. The main process never
  loads Actual's library (a test walks its imports).

The steps run in order, and a refusal stops the rest: a request without a good
token never has its body parsed or kept, starts no worker and asks Actual
nothing. The HTTP checks, one by one, are in
[src/transport/](../src/transport/README.md).

**In every setup:**

- **A user who isn't listed is refused.** An empty or wrong configuration
  refuses to start; it never means "everyone".
- **Each user has their own [Actual API key](actual-key.md).** It isn't what
  their app sends to get in: it leaves the server only to reach Actual.
- **A server knows users in one way,** which the settings call the *auth
  mode*. With `ACTUAL_HTTP_PORT` set, `ACTUAL_AUTH_MODE` is `tokens`, the
  default, `oidc` or `oauth`. To have two of them, run two servers, on two
  names. Without that port there is no mode: the server talks to the one app that started it,
  over *stdio*, the program's own input and output.

## On your computer

There is no network address, login or token here: the program serves the user
who started it.

```mermaid
sequenceDiagram
    participant C as your AI app
    participant S as the server
    participant W as a worker process
    participant A as Actual server
    C->>S: starts it, with the settings in its environment
    Note over S: Reads its settings, then removes<br/>them from its environment
    alt a setting is missing or wrong
        S-->>C: says which one in its log, and exits
    else the settings are well formed
        S->>W: check: can the budget be opened?
        W->>A: downloads it, with your key
        alt it can't, or not within 12 seconds
            S-->>C: says why in its log, and exits
        else it opens
            Note over W: Removes its copy and exits
            S-->>C: ready: the tools it has
            loop each question
                C->>S: calls a tool
                S->>W: a new worker
                W->>A: downloads the budget as it is now
                A-->>W: the budget
                W-->>S: what the tool asked for
                Note over W: Removes its copy and exits
                S-->>C: the answer
            end
        end
    end
    C->>S: closes, and the server exits
```

- **It checks before it serves.** At start it opens your budget once, so
  "connected" means that your key, Sync ID and encryption password work. The
  limit is `ACTUAL_START_TIMEOUT_SECONDS`, 12 by default.
- **With [several budgets](principals.md#several-budgets-for-one-user)** the
  check opens each of them in turn, within the same limit, and one that
  doesn't open stops the start: the log says which by its place in the list.
- **Each question reads the budget again,** in a process of its own that ends
  with it: [a worker's life](#the-worker-process).

## A user with several budgets

```mermaid
flowchart TD
    Q["a call: get_net_worth, budget: Shop"]
    W{"is Shop one of<br/>this user's names?"}
    N["refused, with their names"]
    subgraph person [made for this user alone]
        H["Household: its tools"]
        S["Shop: its tools"]
        L["one line of reads and changes"]
        SH["Household's source"]
        SS["Shop's source"]
    end
    K[a worker, with Shop's key]
    Q --> W
    W -- no, or none given --> N
    W -- yes --> S
    H --> SH
    S --> SS
    SH --> L
    SS --> L
    L -- "its turn" --> K
```

- **Each budget has its own tools, source, key and workers,** as if it were
  the user's only one. The call's `budget` only chooses which of them run,
  so nothing there could mix two.
- **The names are the user's own.** They are in that user's list of tools
  and in their answers. Another user may use the same ones for theirs.
- **They share one queue:** one copy at a time per user, not per budget.
- **A budget taken away** has its reads and changes stopped, and the user's
  others go on.
- **A change with a request key used in another of their budgets is
  refused.** The main process remembers, while it runs, a hash of each key and
  the budget it was for, also while the user has one budget, so that one
  added later refuses it too.

With one budget there is nothing to choose, and its tools are used as they
are. A user who enrolled on the page adds, renames and removes their budgets
there; a change to one stops what ran in it at once, and nothing in the others
([0042](decisions/0042-several-budgets-on-the-page.md)). Why it is built this
way: [0036](decisions/0036-several-budgets-through-one-connection.md).

## The worker process

```mermaid
sequenceDiagram
    participant T as a tool
    participant S as the main process
    participant W as the worker
    participant A as Actual server
    T->>S: open this user's budget
    Note over S: Waits for this user's turn
    S->>W: starts it, with no ACTUAL_ variable in its environment
    S->>W: this user's server, Sync ID, and where their key is
    Note over W: Reads the key, and the encryption<br/>password if there is one
    W-->>S: ready
    S->>W: open
    Note over W: Makes a private temporary folder<br/>(only the server's account can open it)
    W->>A: downloads the budget and its latest changes, with the key
    A-->>W: the budget
    Note over W: Clears the key from Actual's library,<br/>so nothing can be sent back
    W-->>S: opened
    loop what the tool needs
        T->>S: accounts, transactions, ...
        S->>W: the same
        W-->>S: rows from its copy
        S-->>T: the same
    end
    T->>S: done
    S->>W: close
    W-->>S: closed
    Note over W: Removes its copy, and exits
    Note over S: Sweeps any copy a dead worker left,<br/>then gives the turn to the next read
    S-->>T: closed: the answer can go out
```

- **One user's reads take turns,** whichever budget they are of; another
  user's don't wait for them. Up to 20 of one user's reads wait, and one
  more is refused (`busy`).
- **No step may take longer than `ACTUAL_READ_TIMEOUT_SECONDS`:** the
  start, the download, each read, or the wait for the read ahead. Past it
  the worker is killed, its copy is swept, and the question fails with
  `timeout`.
- **A worker that crashes or is killed fails only its own read.** Its
  copy is swept before anyone hears that it failed, and the next question
  starts a new one.
- **A copy goes with its worker.** A write Actual's library still had under
  way can hold up the removal: the worker tries again, for up to a second,
  and what it can't remove the main process sweeps once the worker is gone.
  One that stays even so is an error in the log, once, with the system's
  code, and is tried again at each sweep. A sweep knows a copy by a marker
  file, which goes last and is put back if the folder stays. A worker killed
  just after the marker went, or a marker that can't be written back (a full
  disk), leaves a folder no sweep removes: the budget is gone from it by
  then, but a late write's `metadata.json` can be there.
- **A read writes nothing to your budget.** Opening one with Actual's
  library normally can (it posts scheduled payments that are due); the
  adapter prevents it
  ([decision 0004](decisions/0004-opening-a-budget-never-writes.md)).

## How changes are saved

A change has a worker of its own, which starts, waits its turn and ends
as a read's does. Only that worker is told that it may write; one started
to read refuses to.

```mermaid
sequenceDiagram
    participant T as a tool that writes
    participant S as the main process
    participant W as the worker
    participant A as Actual server
    T->>S: open this user's budget for a change
    Note over S: Are writes on for them?<br/>If not: refused, no worker
    S->>W: starts it as for a read, told that it may write
    W->>A: downloads the budget and its latest changes, with the key
    A-->>W: the budget
    Note over W: Clears the key from Actual's library
    T->>W: add, update or delete this transaction,<br/>reconcile this account, or change this schedule
    Note over W: Is it done already? Can the budget<br/>hold it as asked? If not: refused
    Note over W: Finds the schedule a new one pays, and what<br/>your rules fill in, and makes the change in its copy
    Note over W: Tells its copy that Actual's schedules ran today,<br/>so that sending the change posts none
    W->>A: sends that change, with the key for this once
    A-->>W: has it
    Note over W: Clears the key again,<br/>and reads back what it changed
    W-->>T: the transaction, account or schedule, as it is now
    Note over W: Removes its copy, and exits
```

- **It answers only once Actual has the change.** If the connection fails
  or the worker is stopped after it began, the answer is
  `write-unconfirmed`: it may be saved or not. The same call again finds
  out, and never saves it twice.
- **It posts no scheduled payment.** Actual's library does, after a sync, for
  the schedules that are due, unless its copy says that they ran today. The
  worker says so before it sends each change. That is kept in the copy, and
  never sent.
- **Applying budget automations takes two workers,** one after the other. In the
  first is started to read: Actual applies them in its copy, which is never sent.
  If that gives the amounts the user saw, the second saves them, and nothing
  else.
- **Between the check and the save someone may change the same
  transaction** in Actual, a second or so. As between two of Actual's own
  apps, the later one stays.

Why it is built this way:
[0019](decisions/0019-writes-are-off-and-one-at-a-time.md), and for the
schedule,
[0030](decisions/0030-a-new-transaction-is-linked-to-its-schedule.md), and
what the rules fill in,
[0037](decisions/0037-rules-fill-in-what-is-left-empty.md), and why no
schedule is posted,
[0040](decisions/0040-schedules-are-changed-paid-and-created-by-five-tools.md),
and for automations,
[0046](decisions/0046-automations-are-worked-out-by-actual-in-a-copy.md).

Why a process per user, and per read:
[0007](decisions/0007-a-worker-per-person.md) and
[0010](decisions/0010-a-worker-per-read.md).

## Where secrets are kept

Several users over HTTP, each with a token:

```mermaid
flowchart TD
    subgraph ca [user A's AI app]
        TA[user A's token]
    end
    subgraph cb [user B's AI app]
        TB[user B's token]
    end
    subgraph host [the server's machine]
        M["main process<br/>no Actual key; a token only<br/>while its request is checked"]
        F[("tokens file<br/>hashes only")]
        KA[("user A's key file")]
        KB[("user B's key file")]
        WA["user A's worker<br/>key, and a copy of the budget"]
        WB["user B's worker<br/>key, and a copy of the budget"]
    end
    A[(Actual server)]
    TA --> M
    TB --> M
    F --> M
    M -- "the file's path" --> WA
    M -- "the file's path" --> WB
    KA --> WA
    KB --> WB
    WA -- "user A's key" --> A
    WB -- "user B's key" --> A
```

With the `oidc` mode only the tokens differ: they come from the provider,
expire by themselves, and there is no tokens file. The main process has the
provider's public keys instead, which are no secret. This server has no secret
of the provider's, unless it has the page below.

With the `oauth` mode this server makes the tokens, and has a key of its own to
sign them:

```mermaid
flowchart TD
    TA["user A's AI app<br/>an access token and a refresh token"]
    subgraph host [the server's machine]
        GK[("signing key's file")]
        SK[("sealing key's file")]
        M["main process<br/>both keys; a token only<br/>while its request is checked"]
        DB[("database<br/>each connection, sealed, and<br/>a hash of its refresh tokens")]
    end
    TA -- "access token, at /mcp" --> M
    TA -- "refresh token, at /token" --> M
    GK --> M
    SK --> M
    M <--> DB
```

Neither the database nor the signing key is enough to make a token that works:
a token names a connection, and only the database has those
([how it works](auth/oauth.md#how-a-connection-works)).

With [the page](enrolling.md), the keys of those who enrolled are in a
database, encrypted. With passkeys alone, there is no provider and no client secret,
and the database has each user's passkeys instead, which are public keys; with both,
it has all of this:

```mermaid
flowchart TD
    BA["user A's browser<br/>the key, as it is pasted"]
    subgraph host [the server's machine]
        SK[("sealing key's file")]
        PS[("page's client secret")]
        M["main process<br/>the sealing key; user A's key only<br/>while enrolling, and as a worker starts"]
        DB[("database<br/>each key, encrypted<br/>for its user and budget")]
        WA["user A's worker<br/>key, and a copy of the budget"]
    end
    A[(Actual server)]
    O[sign-in provider]
    BA -- "over HTTPS" --> M
    SK --> M
    PS --> M
    M -- "signing in, if there is a provider" --> O
    M <--> DB
    M -- "a private channel" --> WA
    WA -- "user A's key" --> A
```

A key is encrypted together with whose it is, the Actual server, the budget,
whether writes are on in it, and the name its user gave it. A user has a
key for each of their budgets. Someone who can change the database, without
the sealing key, can't move it to another user or budget, give it another
budget's name, or point it elsewhere: it no longer opens. No worker gets the
sealing key ([decision 0021](decisions/0021-keys-at-rest-are-sealed.md)).

One user over stdio, with the settings in the environment:

```mermaid
flowchart TD
    CC["the AI app's configuration<br/>your key, in plain text"]
    M["main process<br/>your key, in memory"]
    W["your worker<br/>key, and a copy of the budget"]
    A[(Actual server)]
    CC -- "environment" --> M
    M -- "a private channel" --> W
    W -- "your key" --> A
```

| secret | kept in | who has it while running |
| --- | --- | --- |
| a user's Actual API key, and encryption password | a file of its own (principals file), or the AI app's configuration (one user) | that user's worker; the main process only in the one-user form, where it arrives with the environment |
| the same, of a user who [enrolled](enrolling.md) | the database, encrypted | that user's worker; the main process while they enroll, 10 minutes at most, and for a moment as each worker starts |
| the sealing key | a file of its own, not in the database's folder | the main process |
| the page's client secret, with a provider | a file of its own | the main process |
| a user's passkey | their device or password manager; the server keeps its public key, which is no secret | nobody else |
| a recovery code, or a link that makes a passkey | whoever it was shown to; the server keeps a hash | the main process, as it makes one and while it checks one |
| a session of the page | the user's browser, in a cookie; the server keeps a hash, in memory | the main process, while it checks a request |
| the signing key, in the [`oauth`](auth/oauth.md) mode | a file of its own, not in the database's folder | the main process |
| the client secret of an app an admin added | that app; the server keeps a hash | the main process, while it checks a request, and as it is made |
| a user's refresh token, in the `oauth` mode | their AI app; the server keeps a hash | the main process, while it renews |
| a user's token | their AI app; the server keeps a hash (`tokens`), or nothing (`oidc`, `oauth`) | the main process, while it checks a request; no tool or worker sees it |
| the decrypted budget | nowhere for good: a temporary folder for the length of a read, which also holds the key, as Actual's library saves it there | that user's worker |

- **None of them is in the log,** which names the user, the tool and
  the outcome.
- **The limit of this:** the main process and the workers run as one account
  of the machine. Keeping users apart protects them from this server's
  mistakes, not from anyone controlling that account, who can read every key
  file, the sealing key's included ([Privacy](privacy.md)).
