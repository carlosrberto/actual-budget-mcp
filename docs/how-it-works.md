# How it works

What a question goes through, from your client to Actual and back. What
each part is, in the code, is in [AGENTS.md](../AGENTS.md#layout) and in
the `README.md` of each folder of `src/`.

## The layers a request goes through

```mermaid
flowchart TD
    C([your AI client])
    subgraph main [the server's main process]
        T1["transport: stdio"]
        T2["transport: HTTP<br/>is it for this server, and for /mcp?"]
        A["auth<br/>whose token is it?"]
        P["principals<br/>is this person served?"]
        M["tools, over this person's budget only"]
        Q["this person's queue<br/>one read at a time"]
    end
    subgraph worker [a worker process, for one person and one read]
        L["Actual adapter<br/>the only code that uses Actual's library"]
    end
    B[(Actual server)]
    C -- "over HTTP" --> T2
    C -- "over stdio" --> T1
    T2 --> A
    A -- "a person's name" --> P
    P --> M
    T1 -- "the person was chosen at start" --> M
    M --> Q --> L
    L -- "with this person's key" --> B
```

- **Transport** speaks MCP, and knows nothing about people.
- **Auth** turns a request into a person's name or a refusal, and knows
  nothing about Actual. Over stdio there is no request to recognise: the
  settings name the person, and the server checks at start that they are
  in the principals file.
  How it recognises one is the [auth mode](auth/README.md): a token's hash
  in a file ([drawn here](auth/tokens.md#what-happens-to-one-question)), or
  a provider's signature
  ([drawn here](auth/oidc.md#what-happens-when-someone-connects)).
- **Principals** turns the name into that person's own source of budget
  reads, or refuses it.
- **Tools** get that one source. They can't name another person, or ask
  who is calling.
- **The adapter** runs only in a worker process. The main process never
  loads Actual's library (a test walks its imports).

Each refusal happens before anything after it runs: a request without a
good token never has its body parsed or kept, starts no worker and asks Actual
nothing. The HTTP checks, one by one, are in
[src/transport/](../src/transport/README.md).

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

- **One person's reads take turns;** another person's don't wait for
  them. Up to 20 of one person's reads wait, and one more is refused
  (`busy`).
- **No step may take longer than `ACTUAL_READ_TIMEOUT_SECONDS`:** the
  start, the download, each read, or the wait for the read ahead. Past it
  the worker is killed, its copy is swept, and the question fails with
  `timeout`.
- **A worker that crashes or is killed fails only its own read.** Its
  copy is swept before anyone hears that it failed, and the next question
  starts a new one.
- **Nothing is written to your budget.** Opening one with Actual's
  library normally can (it posts scheduled payments that are due); the
  adapter prevents it
  ([decision 0004](decisions/0004-opening-a-budget-never-writes.md)).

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
This server has no secret of the provider's.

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
| a person's token | their client; the server keeps a hash (`tokens`), or nothing (`oidc`) | the main process, while it checks a request; no tool or worker sees it |
| the decrypted budget | nowhere for good: a temporary folder for the length of a read, which also holds the key, as Actual's library saves it there | that person's worker |

- **None of them is in the log,** which names the person, the tool and
  the outcome.
- **The limit of this:** the main process and the workers run as one user
  of the machine. Keeping people apart protects them from this server's
  mistakes, not from whoever controls that user, who can read every key
  file ([Privacy](privacy.md)).
