# `stdio`: one person, on their own machine

Your client starts the server as a program on your machine and talks to
it directly (over its standard input and output). There is no network
address, no login and no token: whoever starts the program is the one it
serves.

**Use it when** you are the only one, and your client runs on the machine
the server runs on, as Claude Code does. For several people, for
claude.ai or for a phone, use [`tokens`](tokens.md) or [`oidc`](oidc.md).

## Set it up

1. Have [Node 26](../install.md) on the machine your client runs on.
2. [Make an Actual API key, and find the Sync ID](../actual-key.md).
3. Have your client start it. For Claude Code, that is one command:
   [Connect it over stdio](../clients/claude-code.md#over-stdio-for-yourself).

For another client that runs MCP servers over stdio (none was tested),
the program and its settings are:

| what | value |
| --- | --- |
| command | `npx`, by the full path of the one beside Node 26 |
| arguments | `-y` and `@carlosrberto/actual-budget-mcp@0.7` ([which version to name](../install.md#from-npm)) |
| environment | `PATH`, starting with Node 26's folder; `ACTUAL_SERVER_URL`, `ACTUAL_API_KEY`, `ACTUAL_SYNC_ID` and, only for an encrypted budget, `ACTUAL_ENCRYPTION_PASSWORD` |

This prints that folder: `dirname "$(node -p process.execPath)"`. If you
[built the server](../install.md#from-the-source), the command is the full
path of Node 26 (`node -p process.execPath`, in the server's folder), the
argument the full path of `dist/index.js`, and `PATH` isn't needed.

[The settings](../settings.md) lists them all.

### Keeping the key out of the client's configuration

With those variables, your key is in your client's configuration, in
plain text. To keep it in a file only you can read, use a
[principals file](../principals.md) with
one person in it, and
[save the key in a file](../actual-key.md#save-it-in-a-file) with the
commands there, which don't show it or leave it in your shell's history.
The environment is then only:

| variable | value |
| --- | --- |
| `ACTUAL_PRINCIPALS_FILE` | the full path of the principals file |
| `ACTUAL_PRINCIPAL` | your `id` in it |

The server refuses to start with both forms. For Claude Code, the command
is in
[With a principals file](../clients/claude-code.md#with-a-principals-file).

## What happens

```mermaid
sequenceDiagram
    participant C as your client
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
  "connected" means that your key, Sync ID and encryption password work.
  The limit is `ACTUAL_START_TIMEOUT_SECONDS`, 12 by default.
- **Several budgets** need [a principals
  file](../principals.md#several-budgets-for-one-person). The check opens each
  of them in turn, within the same limit, and one that doesn't open stops the
  start: the log says which by its place in the list.
- **Each question reads the budget again,** in a process of its own that
  ends with it: [a worker's life](../how-it-works.md#a-workers-life-for-one-read).

## Mistakes it invites

- **Putting it behind a bridge or a tunnel to reach it from elsewhere.**
  The server has no idea who is on the other side: whoever reaches the
  bridge is you, and reads your budget. To reach it from elsewhere, use
  [`tokens`](tokens.md) or [`oidc`](oidc.md).
- **Sharing the configuration,** with a colleague or in a repository. It
  holds your key. In Claude Code, that is what `--scope project` does.
- **Recording `node` or `npx` alone.** Your client may start it in a folder
  where they are another version, and the server refuses to start on any
  but Node 26. `npx` finds Node through `PATH`, so give it that too.
- **Copying the Budget ID instead of the Sync ID.** They are next to each
  other in Actual; the server says `budget-not-found`.
- **Using a key made with another budget open.** The same
  `budget-not-found`: a key reaches only the budget it was made for.
- **Setting `ACTUAL_ENCRYPTION_PASSWORD` to nothing.** Leave it out if the
  budget isn't encrypted; set but empty is refused.
- **Expecting a new key to be picked up.** The variables are read once,
  when the client starts the server: change them, then restart it. With a
  principals file, the key's file is read again for each question.
