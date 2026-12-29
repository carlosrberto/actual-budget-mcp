# Access tokens: every case

This page is the reference for a server with access tokens. **To set one up,
follow [the guide](../setup/tokens.md),** which has every step and file. The
setting is `ACTUAL_AUTH_MODE=tokens`, the default.

You make an **access token** for each user, or for each of their devices: a
long random password. Their app sends it with every request, so the server
knows whose budget to open. A request without a good one is refused before any
budget is touched.

**Use it when** several users share one server, or when your app isn't on the
server's machine: Claude Code anywhere, or [claude.ai and the Claude
apps](../clients/claude.md) on a personal plan. For yourself on one computer,
[no server is needed](../setup/on-your-computer.md). ChatGPT, and Claude on a
Team or Enterprise plan, need users to [sign in](oidc.md).

## Make, list and revoke tokens

The `token` command changes the tokens file. How you run it depends on how the
server runs:

| the server runs | the command |
| --- | --- |
| in [the container](../container.md) | `docker compose run --rm -T actual-budget-mcp token …` |
| from npm | `npx -y @carlosrberto/actual-budget-mcp@0.8 token …` |
| from [a build of your own](../install.md#from-the-source) | `node dist/index.js token …`, in its folder |

| in place of `token …` | what it does |
| --- | --- |
| `token create user-a --name "User A's laptop"` | makes a token for a user of the principals file, and prints it **once** |
| `token list` | each token's id, user, date and name |
| `token revoke <id>` | the token stops working at once |

- **None needs a restart.** A change to the principals file does.
- **A token is `abm_` and 43 more characters.** The tokens file keeps only its
  hash, so a lost one is replaced, not recovered.
- **One for each user, or for each of their devices.** Then a lost laptop's
  can be revoked alone.
- **Run it as the account the server runs as,** never as root. The tokens file
  is readable only by whoever ran the command last. If that is another
  account, the server can't read the file, and answers everyone with `503`.

## Without a container

You need the server [from npm or a build](../install.md), a [principals
file](../principals.md), and each user's [key in a
file](../actual-key.md#save-it-in-a-file). Run these as the account the server
will run as, in zsh or bash, with a build in its folder.

### 1. Name the files

The server and the `token` command read the same settings. You don't
make the tokens file: the next step does.

```sh
files="$HOME/actual-budget-mcp-files"
mkdir -p "$files/config/secrets" "$files/data"
chmod 700 "$files" "$files/config" "$files/config/secrets" "$files/data"
export ACTUAL_PRINCIPALS_FILE="$files/config/principals.json"
export ACTUAL_TOKENS_FILE="$files/data/tokens.json"
```

These last as long as the terminal. Don't start Claude Code from it if it runs
this server over stdio too: it passes them on, and that server refuses to
start with both forms.

### 2. Make a token for each user

```sh
node dist/index.js token create user-a --name "User A's laptop"
```

You should see the token, and `Made token … for user-a`. Give it to that
user only, as you would a password: whoever has it reads their budget.

### 3. Start the server

```sh
ACTUAL_HTTP_PORT=8080 "$(node -p process.execPath)" dist/index.js
```

You should see a line with `"event":"start","outcome":"ok"`. It serves MCP at
`http://127.0.0.1:8080/mcp`, to this machine only.

- **It refuses to start** if there are no tokens, or if one is for a user
  who isn't in the principals file.
- **To stop it,** press Ctrl+C, or send its process `SIGTERM`. To restart it,
  stop it and run the same again.
- **Use the full path of Node,** as above. A version manager's `node` can be a
  small program that starts the real one (Volta's is). Killing that one leaves
  the server running, with the users it had before.
- **`listen-failed` in its log** means that something else has the port, often
  the server you meant to stop.
- **It stops with the terminal.** To keep it running, use a service manager, or
  [the container](../container.md).

Then [put HTTPS in front](#let-users-reach-it), connect your app ([Claude
Code](../clients/claude-code.md#with-an-access-token), or [claude.ai and the
Claude apps](../clients/claude.md#with-a-token-on-a-personal-plan)), and
[invite others](../setup/tokens.md#invite-someone).

## Let users reach it

The server speaks plain HTTP, and a token sent over it can be read on the way.
So a reverse proxy with TLS goes in front. [The
guide](../setup/tokens.md#7-put-https-in-front) has one with Caddy. Any will
do, if it passes on the original `Host` and the `Authorization` header, and
passes each answer on as it comes.

Set `ACTUAL_HTTP_ALLOWED_HOSTS` to the name in the address, such as
`mcp.example.com`.

| the proxy is | the server listens on |
| --- | --- |
| on the same machine | `127.0.0.1`, as it does by default |
| in a container beside the server's | the image's own port, 8080, by the service's name: `actual-budget-mcp:8080` |
| on another machine | this machine's address on a private network that the proxy is on too: `ACTUAL_HTTP_ADDRESS` or, with compose, `ports: ["10.0.0.5:8080:8080"]` |

> [!WARNING]
> With the proxy on another machine, that hop is plain HTTP: whoever can watch
> that network can read the tokens and the answers. Have a firewall let only
> the proxy reach the port.
>
> Don't listen on every network (`0.0.0.0`, or `ports: ["8080:8080"]`).
> Whoever reaches the port goes around the proxy and its TLS. The allowed
> names don't stop them, as a client can send any `Host`.

A proxy that checks a server's health can ask `GET /health`, which answers
`200` to anyone, by an allowed name.

## What happens to one question

```mermaid
sequenceDiagram
    participant C as the user's AI app
    participant H as HTTP handler
    participant A as auth (tokens)
    participant P as the users served (pool)
    participant Q as the user's queue
    participant W as the user's worker
    participant B as Actual server
    C->>H: POST /mcp, with a token
    Note over H: Refuses a foreign Host or Origin (403)<br/>and any path but /mcp (404)<br/>(GET /health is answered to anyone)
    H->>A: whose token is it?
    alt no token, or malformed, unknown or for two users
        A-->>H: refused
        H-->>C: 401
    else the tokens file can't be used
        A-->>H: can't tell
        H-->>C: 503
    else one user, the user
        A-->>H: the user
        H->>P: the user's budget?
        opt they aren't among the users the server started with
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
  users, the answer is `401`; if the file can't be used, `503`; if the
  token's user isn't among those the server started with, `403`. The
  request's body hasn't been parsed or kept, and no budget has been
  touched.
- **Each user has a queue of their own.** One of user A's questions is
  read at a time, and up to 20 more wait. One past that gets the error
  `busy` as the tool's answer. User B's don't wait for them.
- **Each read has a process of its own, the worker,** and only it reads
  that user's Actual key. It opens the budget, gives its answer,
  removes its copy and exits.

The server's log, on its stderr, says why it refused a request
(`"event":"request"` and a `code`), never the token. If nothing reads
it, the server goes on and drops lines, then says how many
(`"event":"log"`).

## Mistakes it invites

- **One token for several users.** The server takes them all for one user, and
  shows them that user's budget. The server can't tell. This is what a shared
  connector on a Claude Team or Enterprise plan does, and a proxy that adds
  the same token to everything.
- **Serving it without TLS,** or leaving its port open beside the proxy. The
  token crosses the network readable, and works for whoever read it until it
  is revoked.
- **Leaving the files open to others.** Whoever can write the tokens file can
  let themselves in as anyone in the principals file, and whoever can read a
  key's file has that budget. The server doesn't check their permissions.
- **Forgetting the name in `ACTUAL_HTTP_ALLOWED_HOSTS`,** or a proxy that
  replaces `Host`: every request is a `403`, "This Host is not allowed".
- **Waiting for a token to expire.** None does, and nothing says when one was
  last used. Revoke it when a device is lost or someone leaves.

## When a user leaves

In a container, [the
guide](../setup/tokens.md#when-someone-leaves-or-loses-a-laptop) has each
command. In this order:

1. **Revoke each of their tokens** (`token list`, `token revoke <id>`).
   That stops them at once.
2. **Take them off the principals file,** and delete their key's file.
3. **Restart the server.** Until then it still has them. It doesn't start
   if a token of theirs is left.
4. **They [revoke the key in
   Actual](../actual-key.md#what-to-know-about-the-key),** since you have had
   it.
5. **With an OAuth proxy in front, take them off it too:** it has its own
   list of users, and a copy of their token.
