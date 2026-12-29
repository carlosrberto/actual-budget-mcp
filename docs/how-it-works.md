# How it works

What a question goes through, from your AI app to Actual and back. You don't
need this page to use the server or to set it up. In short:

1. Your app sends the question's tool call, with your token if it is over HTTP.
2. The server finds out whose call it is, or refuses it.
3. It starts a separate process for you, which downloads your budget with your
   Actual key.
4. That process answers, deletes its copy and ends.

The words used here: a *tool* is one thing the server can do, such as
`list_accounts`; a *principal* is a person the server answers to; a *worker*
is that separate process. What each part is, in the code, is in
[AGENTS.md](../AGENTS.md#layout) and in the `README.md` of each folder of
`src/`.

## The layers a request goes through

```mermaid
flowchart TD
    C([your AI client])
    subgraph main [the server's main process]
        T1["transport: stdio"]
        T2["transport: HTTP<br/>is it for this server, and for /mcp?"]
        A["auth<br/>whose token is it?"]
        P["principals<br/>is this person served?"]
        E["enrollment, if turned on<br/>the page where people enroll"]
        M["tools, over this person's budget only"]
        Q["this person's queue<br/>one read or change at a time"]
    end
    subgraph worker [a worker process, for one person, and one read or change]
        L["Actual adapter<br/>the only code that uses Actual's library"]
    end
    B[(Actual server)]
    C -- "over HTTP" --> T2
    C -- "over stdio" --> T1
    T2 --> A
    BR([a person's browser]) -- "/enroll" --> T2
    T2 -- "/enroll" --> E
    E -- "who enrolled, asked at each request" --> P
    A -- "a person's name" --> P
    P --> M
    T1 -- "the person was chosen at start" --> M
    M --> Q --> L
    L -- "with this person's key" --> B
```

- **Transport** speaks MCP, and knows nothing about people.
- **Auth** turns a request into a person's name or a refusal, and knows
  nothing about Actual. Over stdio there is no request to recognise: the
  settings name the person, and the server checks at start that they are in
  the principals file. How it recognises one is the [auth
  mode](auth/README.md): a token's hash in a file ([drawn
  here](auth/tokens.md#what-happens-to-one-question)), or a provider's
  signature ([drawn here](auth/oidc.md#what-happens-when-someone-connects)).
- **Principals** turns the name into that person's own source of budget
  reads, or refuses it. Someone with
  [several budgets](#someone-with-several-budgets) has a source for each.
- **Enrollment** is there only when [the page](enrolling.md) is turned on. It
  keeps the people who enroll in a database, beside those of the principals
  file, and knows nothing about MCP. Someone found in both is refused. When a
  person changes something, or an admin stops them, what they have running is
  stopped, and their next request finds them as they are now. To check a key
  or a budget it starts a worker too, as below
  ([drawn here](enrolling.md#what-happens-when-someone-enrolls)).
- **Tools** get that one source. Those that change a budget exist only
  for a person whose writes are on. They can't name another person, or ask
  who is calling.
- **The adapter** runs only in a worker process. The main process never
  loads Actual's library (a test walks its imports).

Each refusal happens before anything after it runs: a request without a
good token never has its body parsed or kept, starts no worker and asks Actual
nothing. The HTTP checks, one by one, are in
[src/transport/](../src/transport/README.md).

## Someone with several budgets

```mermaid
flowchart TD
    Q["a call: get_net_worth, budget: Shop"]
    W{"is Shop one of<br/>this person's names?"}
    N["refused, with their names"]
    subgraph person [made for this person alone]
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
  the person's only one. The call's `budget` only chooses which of them run,
  so nothing there could mix two.
- **The names are the person's own.** They are in that person's list of tools
  and in their answers. Another person may use the same ones for theirs.
- **They share one line:** one copy at a time per person, not per budget.
- **A budget taken away** has its reads and changes stopped, and the person's
  others go on.
- **A change with a request key used in another of their budgets is
  refused.** The main process remembers, while it runs, a hash of each key and
  the budget it was for, also while the person has one budget, so that one
  added later refuses it too.

With one budget there is nothing to choose, and its tools are used as they
are. Someone who enrolled on the page adds, renames and removes their budgets
there; a change to one stops what ran in it at once, and nothing in the others
([0042](decisions/0042-several-budgets-on-the-page.md)). Why it is built this
way: [0036](decisions/0036-several-budgets-through-one-connection.md).

## A worker's life, for one read

```mermaid
sequenceDiagram
    participant T as a tool
    participant S as the main process
    participant W as the worker
    participant A as Actual server
    T->>S: open this person's budget
    Note over S: Waits for this person's turn
    S->>W: starts it, with no ACTUAL_ variable in its environment
    S->>W: this person's server, Sync ID, and where their key is
    Note over W: Reads the key, and the encryption<br/>password if there is one
    W-->>S: ready
    S->>W: open
    Note over W: Makes a private temporary folder<br/>(only its user can open it)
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

- **One person's reads take turns,** whichever budget they are of; another
  person's don't wait for them. Up to 20 of one person's reads wait, and one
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

## A change, for someone whose writes are on

A change has a worker of its own, which starts, waits its turn and ends
as a read's does. Only that worker is told that it may write; one started
to read refuses to.

```mermaid
sequenceDiagram
    participant T as a tool that writes
    participant S as the main process
    participant W as the worker
    participant A as Actual server
    T->>S: open this person's budget for a change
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
- **Between the check and the save someone may change the same
  transaction** in Actual, a second or so. As between two of Actual's own
  apps, the later one stays.

Why it is built this way:
[0019](decisions/0019-writes-are-off-and-one-at-a-time.md), and for the
schedule, [0030](decisions/0030-a-new-transaction-is-linked-to-its-schedule.md),
and what the rules fill in,
[0037](decisions/0037-rules-fill-in-what-is-left-empty.md), and why no
schedule is posted,
[0040](decisions/0040-schedules-are-changed-paid-and-created-by-five-tools.md).

Why a process per person, and per read:
[0007](decisions/0007-a-worker-per-person.md) and
[0010](decisions/0010-a-worker-per-read.md).

## Who holds which secret

Several people over HTTP, each with a token:

```mermaid
flowchart LR
    subgraph ca [user A's client]
        TA[user A's token]
    end
    subgraph cb [user B's client]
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

With the `oidc` mode the picture is the same but for the tokens: they come
from the provider, expire by themselves, and there is no tokens file. The
main process has the provider's public keys instead, which are no secret.
This server has no secret of the provider's, unless it has the page below.

With [the page](enrolling.md), the keys of those who enrolled are in a database,
encrypted:

```mermaid
flowchart LR
    BA["user A's browser<br/>the key, as it is pasted"]
    subgraph host [the server's machine]
        SK[("sealing key's file")]
        PS[("page's client secret")]
        M["main process<br/>the sealing key; user A's key only<br/>while enrolling, and as a worker starts"]
        DB[("database<br/>each key, encrypted<br/>for its person and budget")]
        WA["user A's worker<br/>key, and a copy of the budget"]
    end
    A[(Actual server)]
    O[OAuth provider]
    BA -- "over HTTPS" --> M
    SK --> M
    PS --> M
    M -- "signing in" --> O
    M <--> DB
    M -- "a private channel" --> WA
    WA -- "user A's key" --> A
```

A key is encrypted together with whose it is, the Actual server, the budget,
whether writes are on in it, and the name its person gave it. A person has a
key for each of their budgets. Someone who can change the database, without
the sealing key, can't move it to another person or budget, give it another
budget's name, or point it elsewhere: it no longer opens. No worker gets the
sealing key ([decision 0021](decisions/0021-keys-at-rest-are-sealed.md)).

One person over stdio, with the settings in the environment:

```mermaid
flowchart LR
    CC["the client's configuration<br/>your key, in plain text"]
    M["main process<br/>your key, in memory"]
    W["your worker<br/>key, and a copy of the budget"]
    A[(Actual server)]
    CC -- "environment" --> M
    M -- "a private channel" --> W
    W -- "your key" --> A
```

| secret | kept in | who has it while running |
| --- | --- | --- |
| a person's Actual API key, and encryption password | a file of its own (principals file), or the client's configuration (one person) | that person's worker; the main process only in the one-person form, where it arrives with the environment |
| the same, of someone who [enrolled](enrolling.md) | the database, encrypted | that person's worker; the main process while they enroll, 10 minutes at most, and for a moment as each worker starts |
| the sealing key | a file of its own, not in the database's folder | the main process |
| the page's client secret | a file of its own | the main process |
| a session of the page | the person's browser, in a cookie; the server keeps a hash, in memory | the main process, while it checks a request |
| a person's token | their client; the server keeps a hash (`tokens`), or nothing (`oidc`) | the main process, while it checks a request; no tool or worker sees it |
| the decrypted budget | nowhere for good: a temporary folder for the length of a read, which also holds the key, as Actual's library saves it there | that person's worker |

- **None of them is in the log,** which names the person, the tool and
  the outcome.
- **The limit of this:** the main process and the workers run as one user
  of the machine. Keeping people apart protects them from this server's
  mistakes, not from whoever controls that user, who can read every key
  file, the sealing key's included ([Privacy](privacy.md)).
