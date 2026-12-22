# `tokens`: several people, each with a token

One server for everyone, over HTTP. You make a **token** for each person;
their client sends it with every request, and it says who is asking. A
request without a good one is refused before any budget is touched.

**Use it when** several people share one server, or when your client
isn't on the server's machine: Claude Code anywhere, or
[claude.ai and the Claude apps](../clients/claude.md) on a personal plan.
For yourself on one machine, [`stdio`](stdio.md) is simpler. ChatGPT, and
Claude on a Team or Enterprise plan, need
[OAuth](README.md#signing-in-with-oauth), which isn't built yet.

## Set it up

You need [the server built](../../README.md#building-it-from-the-source),
or [its container](../../README.md#running-it-as-a-container), which has
its own commands for steps 2 and 3.

**1. List the people.** Each one
[makes an Actual API key](../actual-key.md) as themselves, and you write
the [principals file](../../README.md#several-people-a-principals-file):
who they are, which budget, and where their key's file is.

**2. Name the files.** The server and the `token` command read the same
variables. In the folder where you built it (so that `node` is 26), in
zsh or bash, with your own paths:

```sh
export ACTUAL_PRINCIPALS_FILE=/etc/actual-budget-mcp/principals.json
export ACTUAL_TOKENS_FILE=/etc/actual-budget-mcp/tokens.json
```

You don't make the tokens file: the next step does, in a folder that has
to be there already.

**3. Make a token for each person,** or one for each of their devices:

```sh
node dist/index.js token create user-a --name "User A's laptop"
```

It prints the token (`abm_` and 43 more characters) **once**. Give it to
that person only, as you would a password: whoever has it reads their
budget. The tokens file keeps only its hash, so a lost one is replaced,
not recovered.

```sh
node dist/index.js token list          # id, person, time, name
node dist/index.js token revoke <id>   # stops working at once
```

Neither needs a restart. A change to the principals file does.

**4. Start it:**

```sh
ACTUAL_HTTP_PORT=8080 node dist/index.js
```

It serves MCP at `http://127.0.0.1:8080/mcp`, to this machine only. It
refuses to start if there are no tokens, or if one is for a person who
isn't in the principals file.

**5. Let people reach it.** Put a reverse proxy with TLS in front: the
server speaks plain HTTP, and a token sent over it can be read on the
way.

- Set `ACTUAL_HTTP_ALLOWED_HOSTS` to the name people use, such as
  `mcp.example.com`, and have the proxy pass the original `Host` header.
- If the proxy isn't on the same machine, also set `ACTUAL_HTTP_ADDRESS`
  to `0.0.0.0`.
- A proxy that checks a server's health can ask `GET /health`, which
  answers `200` to anyone, by an allowed name.

**6. Each person connects their client,** with their own token:
[Claude Code](../clients/claude-code.md#over-http-with-a-token),
[claude.ai and the Claude apps](../clients/claude.md).

## What happens to one question

```mermaid
sequenceDiagram
    participant C as the user's client
    participant H as HTTP handler
    participant A as auth (tokens)
    participant P as the people served (pool)
    participant Q as the user's queue
    participant W as the user's worker
    participant B as Actual server
    C->>H: POST /mcp, with a token
    Note over H: Refuses a foreign Host or Origin (403)<br/>and any path but /mcp (404)<br/>(GET /health is answered to anyone)
    H->>A: whose token is it?
    alt no token, or malformed, unknown or for two people
        A-->>H: refused
        H-->>C: 401
    else the tokens file can't be used
        A-->>H: can't tell
        H-->>C: 503
    else one person, the user
        A-->>H: the user
        H->>P: the user's budget?
        opt they aren't among the people the server started with
            P-->>H: nobody by that name
            H-->>C: 403, and it ends here
        end
        P-->>H: their queue
        Note over H: Takes the token off the request,<br/>then reads its body
        H->>Q: a read, please
        alt 20 reads already waiting
            Q-->>H: busy
            H-->>C: 200, with the tool's error, busy
        else their turn, now or after the reads before it
            Q->>W: start, for the user's budget
            W->>B: open the budget, with their Actual key
            B-->>W: the user's budget
            W-->>H: the accounts
            Note over W: Removes its copy of the budget and exits
            H-->>C: 200, with the answer
        end
    end
```

- **First, where the request is for:** a `Host` or `Origin` this server
  doesn't allow is a `403`, and any path but `/mcp` a `404` (`/health` aside).
- **Then the token,** against the tokens file as it is at that moment.
  With no token, or one that is malformed, unknown or listed for two
  people, the answer is `401`; if the file can't be used, `503`; if the
  token's person isn't among those the server started with, `403`. The
  request's body hasn't been read yet, and no budget has been touched.
- **Each person has a queue of their own.** One of user A's questions is
  read at a time, and up to 20 more wait. One past that gets the error
  `busy` as the tool's answer. User B's don't wait for them.
- **Each read has a process of its own, the worker,** and only it reads
  that person's Actual key. It opens the budget, gives its answer,
  removes its copy and exits.

The server's log, on its stderr, says why it refused a request
(`"event":"request"` and a `code`), never the token. If nothing reads
it, the server goes on and drops lines, then says how many
(`"event":"log"`).

## Mistakes it invites

- **One token for several people.** They all become one person, and read
  that person's budget. The server can't tell. This is what a shared
  connector on a Claude Team or Enterprise plan does, and a proxy that
  adds the same token to everything.
- **Serving it without TLS.** The token crosses the network readable, and
  works for whoever read it until it is revoked.
- **Running the `token` command as another user,** root included. The
  tokens file is readable only by whoever ran it last, so the server
  can't read it, and answers everyone with `503`. Run it as the server's
  user (with `sudo -u`, say).
- **Leaving the tokens file open to writing.** Whoever can write it can
  let themselves in as anyone in the principals file.
- **Forgetting the name in `ACTUAL_HTTP_ALLOWED_HOSTS`,** or a proxy that
  replaces `Host`: every request is a `403`, "This Host is not allowed".
- **Waiting for a token to expire.** None does, and nothing says when one
  was last used. Revoke it when a device is lost or someone leaves.
- **Revoking the token but not the key.** Whoever runs the server still
  has the person's Actual key: when someone leaves, they
  [revoke it in Actual](../actual-key.md#what-to-know-about-the-key), and
  you take them off the principals file and restart. Revoke their tokens
  first: the server doesn't start with a token for someone who isn't in
  the file.
- **Taking "connected" for "it works".** A client connects with a good
  token; no budget is opened until the first question. Ask one.
