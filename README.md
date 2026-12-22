# actual-budget-mcp

> [!WARNING]
> **Early, and not finished.** What works today: one person on their own
> machine, and several people on one server with a token each, both from
> Claude Code. **Signing in with OAuth** is built and tested against two
> providers, but no real client has been tried with it yet, ChatGPT
> included. claude.ai has worked through an OAuth proxy in front. Until
> 1.0, the tools, the configuration and the files may change in any minor
> release, without a migration path; the
> [releases](https://github.com/carlosrberto/actual-budget-mcp/releases)
> say what did. This warning goes with 1.0.

An [MCP](https://modelcontextprotocol.io) server for
[Actual Budget](https://actualbudget.org) that several people can share:
each person reaches only their own budgets, with their own Actual
credentials, from the AI client they use. It only reads, unless you
[turn writes on](#letting-it-change-a-budget) for a person: then five more
[tools](#the-tools) can add, change and delete transactions, one at a time.
Each person's budget is opened by a process of their own, which alone holds
their key.

## Where to start

| you are | start here |
| --- | --- |
| one person, with Claude Code on your machine | [Claude Code over stdio](docs/clients/claude-code.md#over-stdio-for-yourself) |
| setting it up for several people | [`tokens`](docs/auth/tokens.md), or [`oidc`](docs/auth/oidc.md) for them to sign in; then [the container](#running-it-as-a-container) if you like |
| tired of adding people by hand | with `oidc`, [a page where they enroll themselves](docs/enrolling.md#set-it-up) |
| someone who was told to enroll on a page | [Enrolling](docs/enrolling.md#enrolling) |
| someone who was given a token | [Claude Code](docs/clients/claude-code.md#over-http-with-a-token), or [claude.ai and the Claude apps](docs/clients/claude.md) (not tried with a token yet) |
| someone who was told to sign in | your client's page: [Claude Code](docs/clients/claude-code.md#over-http-signing-in), [claude.ai and the Claude apps](docs/clients/claude.md#signing-in-with-oauth), [ChatGPT](docs/clients/chatgpt.md) |
| not sure which | [How the server knows who is asking](docs/auth/README.md) |

Before you connect anything, read [Privacy](docs/privacy.md): what a tool
returns goes to your AI provider, wherever the server runs. All the pages
are listed in [docs/](docs/README.md), and what is being built, in what
order, in [the plan](docs/plans/v1-server.md).

## The tools

These only read. Amounts are written in the budget's currency,
with Actual's sign: money out is negative. Each answer says what it left
out, and why.

| tool | what it answers |
| --- | --- |
| `list_accounts` | Your accounts, their balances and the totals Actual shows. |
| `get_budget_month` | A month as Actual's budget page shows it: what is left to budget, and each category's budgeted amount, activity and balance. |
| `get_spending_summary` | What was spent in a period, by category, category group, payee or account. |
| `search_transactions` | Transactions by date, account, category, payee, text, size or direction, or those with no category. |
| `list_schedules` | Scheduled payments: when, how much, what is due or missed, and what the next days add up to. |
| `get_category_trend` | One category month by month, with its monthly average. |
| `get_net_worth` | Assets, debts and net worth at the end of each month. |
| `list_categories` | Category groups and their categories. |
| `list_budget_months` | The months the budget has, with each one's totals. |
| `list_payees` | Payees, or those whose name contains some text. |

With [writes on](#letting-it-change-a-budget), and only then:

| tool | what it changes |
| --- | --- |
| `create_transaction` | Adds one transaction to one account, with an existing payee or a new one. One payment can be divided among categories (a split). |
| `create_transfer` | Moves money between two of your accounts: both sides, linked. |
| `update_transaction_category` | Sets, replaces or clears the category of one transaction, or of one part of a split. |
| `update_transaction` | Changes the account, day, amount, payee or notes of one transaction. |
| `delete_transaction` | Deletes one transaction. It can't be brought back. |

A transfer between your accounts is not spending, except one with a
category into an off-budget account. Money in with no category is not
taken off spending either: the answer says how much there is.

**"Today" and "this month" are the server's, not yours.** Run from
Claude Code, the server uses your machine's time zone. In a container it
is UTC unless you set `TZ` (see "Running it as a container"). If it
isn't yours, then for some hours a day the server is a day ahead or
behind: a payment due today can read as missed or still to come, and on
a month's last evening or first morning a question without dates is
answered for the wrong month. Over HTTP one time zone serves everyone.

## Building it from the source

For stdio, or to run it over HTTP without a container. You need:

- **Node 26** (`node --version`); on any other line it refuses to
  start. If your system has another Node, a version manager installs 26
  beside it: the repo's `.node-version` names the line for fnm, mise,
  nodenv and similar, and `package.json` pins it for Volta, so in this
  folder `node` is 26, and elsewhere it may not be.
- **pnpm.** A recent pnpm switches itself to the version this repo
  pins in `package.json`'s `packageManager` field. Without pnpm, or if
  yours doesn't switch, run `npx pnpm@<that version>` in place of
  `pnpm` in the commands below.
- **git.**

```sh
git clone https://github.com/carlosrberto/actual-budget-mcp.git
cd actual-budget-mcp
pnpm install --frozen-lockfile
pnpm build
```

The server is now `dist/index.js` in this folder. Keep the folder where
it is: your client runs the server from it.

**To update it,** in the same folder, then restart your client, or the
server over HTTP. The configuration stays as it is.

```sh
git pull
pnpm install --frozen-lockfile
pnpm build
```

## Settings

The server takes its settings from environment variables: your client
sets them over stdio, you do over HTTP. The `ACTUAL_` ones are read once
at start and then removed from the server's environment; `TZ` is Node's
own.

| variable | required | what |
| --- | --- | --- |
| `ACTUAL_SERVER_URL` | one person | The Actual server's URL, as you open it in a browser, with http:// or https://. |
| `ACTUAL_API_KEY` | one person | Your Actual API key, made while signed in as you (Settings, General, Security, API keys). A secret. |
| `ACTUAL_SYNC_ID` | one person | The budget's Sync ID (Settings, Advanced, in Actual), not its Budget ID. |
| `ACTUAL_ENCRYPTION_PASSWORD` | no | Only for a budget with end-to-end encryption: its encryption password. Leave it out otherwise; set but empty is refused. A secret. |
| `ACTUAL_WRITES` | no | `true` offers the tools that change your budget too; off by default (`false`). With a principals file, each person's entry says it instead. |
| `ACTUAL_PRINCIPALS_FILE` | principals file | Instead of the five above: the path of a principals file, which lists several people and where each one's secrets are (see "Several people"). Not with any of the five. |
| `ACTUAL_PRINCIPAL` | principals file | With ACTUAL_PRINCIPALS_FILE, over stdio: the id of the person this server is for. Not over HTTP, where the request says who is asking. |
| `ACTUAL_START_TIMEOUT_SECONDS` | no | Over stdio: how many seconds the check at start waits for the budget to open: a whole number from 1 to 600, 12 by default. Above 12, raise Claude Code's MCP_TIMEOUT to more than twice it, in milliseconds. |
| `ACTUAL_READ_TIMEOUT_SECONDS` | no | How many seconds one question may take to read the budget, its download included, before the read is stopped: a whole number from 1 to 600, 60 by default. |
| `ACTUAL_HTTP_PORT` | HTTP | Serves over HTTP on this port instead of over stdio, to the people in ACTUAL_PRINCIPALS_FILE: a whole number from 1 to 65535. |
| `ACTUAL_AUTH_MODE` | no | Over HTTP: how the server knows who is asking: `tokens`, the default, by a token you made for them; `oidc`, by their signing in at your OAuth provider. |
| `ACTUAL_TOKENS_FILE` | HTTP, `tokens` | The path of the tokens file, which says whose each token is; made and changed with the `token` command. It holds hashes, never a token. No other mode reads it. |
| `ACTUAL_OIDC_ISSUER` | HTTP, `oidc` | The OAuth provider people sign in at: its issuer, exactly as its discovery document has it, with https://. |
| `ACTUAL_OIDC_PUBLIC_URL` | HTTP, `oidc` | This server's address as people give it to their client, such as https://mcp.example.com/mcp. Its name must be in ACTUAL_HTTP_ALLOWED_HOSTS too. |
| `ACTUAL_OIDC_AUDIENCE` | no | With the `oidc` mode: what the provider puts in a token's `aud` for this server, and for nothing else; several are separated by commas. ACTUAL_OIDC_PUBLIC_URL by default. |
| `ACTUAL_OIDC_CLAIM` | no | With the `oidc` mode: the claim of a token that says who it is, compared with each person's `oidcIdentity` in the principals file. `sub` by default; a JSON Pointer, such as /federated_claims/user_id, for one inside another. |
| `ACTUAL_OIDC_SCOPES` | no | With the `oidc` mode: the scopes clients are told to ask the provider for, separated by spaces. `openid` by default; add those your claim or audience needs. |
| `ACTUAL_HTTP_ADDRESS` | no | Over HTTP: the IP address to listen on, 127.0.0.1 (this machine only) by default; 0.0.0.0 for every network, as in a container. |
| `ACTUAL_HTTP_ALLOWED_HOSTS` | no | Over HTTP: the names clients reach this server by, separated by commas, without a scheme or port, such as mcp.example.com. A request for any other name is refused; localhost, 127.0.0.1 and [::1] are always allowed. |
| `ACTUAL_HTTP_ALLOWED_ORIGINS` | no | Over HTTP: websites a request may say it comes from (its `Origin` header), besides the names above, separated by commas, each with its scheme, such as https://client.example.com. Only for a client whose requests are refused with `origin-not-allowed`. |
| `ACTUAL_ENROLL_DATABASE` | no | Turns on the page where people enroll themselves, with the `oidc` mode: the path of the database it keeps them in, made if it isn't there, in a folder that is. ACTUAL_PRINCIPALS_FILE may then be left out. |
| `ACTUAL_ENROLL_KEY_FILE` | the page | The path of the file with the key that seals people's Actual keys in the database, as `enrollment new-key` prints one. Not in the database's folder. |
| `ACTUAL_ENROLL_SERVER_URL` | the page | The Actual server of everyone who enrolls, as this server reaches it, with http:// or https://. Changing it asks everyone for a key again. |
| `ACTUAL_ENROLL_CLIENT_ID` | the page | The page's own client at the OAuth provider, not the one people's AI clients use, nor one of ACTUAL_OIDC_AUDIENCE. |
| `ACTUAL_ENROLL_CLIENT_SECRET_FILE` | no | The path of a file with that client's secret; left out for a public client. |
| `ACTUAL_ENROLL_SCOPES` | no | The scopes the page asks the provider for, separated by spaces: `openid profile email` by default. `openid` must be one; add what the claims below need. |
| `ACTUAL_ENROLL_CLAIM` | no | The claim of a sign-in that the two lists below are about: `groups` by default, or a JSON Pointer to one inside another. `email` counts only when the provider says it is verified. |
| `ACTUAL_ENROLL_ALLOWED` | the page | Who may enroll: the values of that claim, separated by commas, such as the name of a group. There is no way to say everyone. |
| `ACTUAL_ENROLL_ADMINS` | the page | Who may see the people enrolled, stop them, and turn their writes on: values of the same claim, separated by commas. |
| `ACTUAL_ENROLL_DETAILS_FILE` | no | The path of a file with what people must type in their AI client, such as a client ID, which the page shows to whoever is enrolled. |
| `TZ` | no | The time zone whose day is "today" in the answers, such as Europe/Lisbon. The machine's by default, which in a container is UTC; a name it doesn't know is read as UTC. |

The server never takes Actual's server password: in Actual, that
password opens every budget on the server, not one person's. Other
`ACTUAL_` variables, such as `ACTUAL_PASSWORD` from another Actual
tool, are not read: the server warns about them by name in its log, and
removes them from its environment.

## Letting it change a budget

Off by default, and per person. Turn it on for yourself with
`ACTUAL_WRITES=true`, or for a person of a principals file with
`"writes": true` in their entry, then restart the server. For someone who
[enrolled themselves](docs/enrolling.md), an admin does it on the page, with
no restart. Your client may
need to read the tools again. To turn it off, take the setting out and
restart.

- **For anyone else the tools aren't there,** and a call to one is
  refused.
- **Your AI client should ask you before each change.** The tools say
  that they write; whether the client asks is its setting, so don't choose
  "always allow" for them. A model can be misled, by a note in your budget
  too.
- **Each call changes one thing,** and answers only once Actual has it.
  When it can't tell, it says `write-unconfirmed`: asking for the same
  again never adds a second one.
- **There is no undo.** An update's answer says what was there before, so
  you can ask for that again. A deleted transaction can only be added again,
  as a new one: Actual has no way to bring it back. The answer says all of
  what it was.
- **A payment that a schedule expects is linked to it,** as in Actual's
  app, so that a schedule that posts by itself doesn't add it again. The
  answer names the schedule.
- **Your other rules in Actual change nothing** of what it adds: it saves
  what was asked, and makes no new rule from it.

`create_transaction` also refuses what looks like a mistake:

- **A day more than ten years ago or one year ahead,** often a mistyped
  year. Actual would add every month in between to your budget. A wrong
  year within those limits isn't noticed.
- **A likely duplicate:** the account already has a transaction with that
  day, amount and payee. A split counts as one, by its whole amount. If it
  really is another, say so, and the client can add it.
- **A request key used for something else.** Your client gives each new
  transaction a key, so that a call repeated after a lost answer finds the
  first one. The same key with anything different is refused, also when
  you changed the first one in Actual since.
- **A split whose parts don't add up** to the amount, exactly.

`create_transfer` does the same, and looks for a likely duplicate on both
accounts, by day and amount: one side may have come with a bank import. To
link two transactions that are there already, use Actual.

`update_transaction` and `delete_transaction` change one row, and only if
it is what the call says it is now: if anything of it changed since, they
refuse (`changed-since`). They also refuse:

- **a transfer,** whose two sides go together, and **a split,** whose parts
  must add up. A part's payee and notes can be changed;
- **a reconciled transaction or a starting balance,** except its notes (its
  category has a tool of its own);
- **anything in a closed account.**

Do those in Actual. A payment whose day, amount or account you change keeps
the schedule it is linked to, or none.

A schedule that posts by itself can still add a payment twice:

- **when it is paid before its day:** Actual looks for a payment only from
  that day on;
- **when one of your rules may make a payee, splits the payment, or
  fails:** the schedule may not be found. The answer says so
  (`scheduleNotChecked`), and you can link it in Actual.

Try it first on a budget you can afford to get wrong. Why it is built
this way: decisions
[0019](docs/decisions/0019-writes-are-off-and-one-at-a-time.md) (writes),
[0028](docs/decisions/0028-update-and-delete-one-plain-transaction.md)
(updates and deletes),
[0029](docs/decisions/0029-a-split-is-a-transaction-a-transfer-is-a-tool.md)
(splits and transfers) and
[0030](docs/decisions/0030-a-new-transaction-is-linked-to-its-schedule.md)
(schedules).

## Several people: a principals file

Instead of the one person's variables, the server can take a
**principals file**: a list of people, each with their own Actual
server, budget and key. Over HTTP it serves all of them (see
[`tokens`](docs/auth/tokens.md) and [`oidc`](docs/auth/oidc.md)); over [stdio](docs/auth/stdio.md), one:
the one `ACTUAL_PRINCIPAL` names. The file holds no secret: each person's
[API key](docs/actual-key.md) and encryption password are in files of
their own, named by path, and only the process that reads that person's
budget reads them.

```json
{
  "principals": [
    {
      "id": "user-a",
      "serverUrl": "https://actual.example.com",
      "syncId": "the budget's Sync ID",
      "apiKeyFile": "/run/secrets/user-a-actual-key"
    },
    {
      "id": "user-b",
      "serverUrl": "https://actual.example.com",
      "syncId": "the budget's Sync ID",
      "apiKeyFile": "secrets/user-b-actual-key",
      "encryptionPasswordFile": "secrets/user-b-encryption-password"
    }
  ]
}
```

- `id`: a short name in lowercase letters, digits, `.`, `_` and `-`,
  unique in the file. The log names the person by it.
- `apiKeyFile`, `encryptionPasswordFile` (only for an encrypted
  budget): a relative path is from the principals file's folder. The
  key file holds the key alone (spaces and line breaks around it are
  ignored); the password file holds the password, and only a final
  line break is dropped. Make them readable by the server's user only
  (`chmod 600`): the server doesn't check that they are.
- `oidcIdentity` (only for the [`oidc`](docs/auth/oidc.md) mode): who the
  person is at the provider they sign in at. The other modes don't read
  it.
- `writes` (`true` or `false`, without quotes; `false` if left out):
  whether this person may [change their
  budget](#letting-it-change-a-budget) through the server.
- Any other field is refused, a key written into the file included: so
  is an empty list, or two entries with one id. A refusal names the
  entry and the field, never a value.

Over stdio, set `ACTUAL_PRINCIPALS_FILE` to the file's path and
`ACTUAL_PRINCIPAL` to an id, and none of `ACTUAL_SERVER_URL`,
`ACTUAL_API_KEY`, `ACTUAL_SYNC_ID`, `ACTUAL_ENCRYPTION_PASSWORD` and
`ACTUAL_WRITES`: the server refuses to start with both forms.

**How it runs** (drawn in [How it works](docs/how-it-works.md)).
Whichever form, the server never loads Actual's
library itself. For each read, or change, it starts a separate process for the
person, which reads the key, downloads the budget, answers and ends,
removing its copy of the budget as it goes: over stdio, the first one at
the check the server makes as it starts, then one per question. A person's
questions are read one at a time, up to 20 waiting (one more gets
`busy`); one whose turn is held longer than
`ACTUAL_READ_TIMEOUT_SECONDS` by the one before it fails with
`timeout`, as does a read that takes longer (its process is then
stopped). A process killed or crashed has its copy removed by the
server right after. Why it is built this way:
[decision 0007](docs/decisions/0007-a-worker-per-person.md) and
[decision 0009](docs/decisions/0009-no-free-text-from-the-library.md).

**Instead of a list,** or beside it, people can
[enroll themselves](docs/enrolling.md) on a page, with the `oidc` mode: each
pastes their own key, which the server keeps encrypted.

## Running it as a container

The image is the HTTP form above, on port 8080: several people, a token
each, or [signing in](docs/auth/oidc.md#set-it-up). For stdio,
[build it from the source](#building-it-from-the-source).

Each release is published as `ghcr.io/carlosrberto/actual-budget-mcp`,
from 0.1.0 on, for amd64 and arm64, under its exact version (`0.1.0`)
and its minor one (`0.1`, which moves to each fix). There is no
`latest`: before 1.0, a new minor version may need a change of yours.
To build one yourself instead, in this repository's folder:
`docker build -t actual-budget-mcp .`, and use that name below.

| in the container | what | mount it |
| --- | --- | --- |
| `/config` | `principals.json`, and the secret files it names | read-only |
| `/data` | `tokens.json`, made by the `token` command; the database, with [the page](docs/enrolling.md#in-the-container) on | the folder, writable: the command replaces the file |
| `/tmp` | each read's copy of the budget, removed when it ends | in memory (`tmpfs`), so a budget is never on disk |

Everything else can be read-only.

**1. Make the two folders,** as the user the server will run as, and
save each person's [Actual API key](docs/actual-key.md) in a file of its
own. This asks for it without showing it:

```sh
mkdir -p -m 700 config config/secrets data
printf "User A's Actual API key: "; IFS= read -rs key; echo
(umask 077; printf '%s' "$key" > config/secrets/user-a-actual-key)
unset key
```

Then write `config/principals.json` (see "Several people"), with paths
relative to it, such as `"apiKeyFile": "secrets/user-a-actual-key"`. Its
`serverUrl` is Actual's address *from the container*, where `localhost`
is the container itself.

**2. Write `compose.yaml`** next to them:

```yaml
services:
  actual-budget-mcp:
    image: ghcr.io/carlosrberto/actual-budget-mcp:0.1
    # Who owns config/ and data/: `id -u` and `id -g` say.
    user: "1000:1000"
    environment:
      # Whose "today" the answers use: a name like Europe/Lisbon. UTC
      # without it.
      TZ: Etc/UTC
      # The name people reach it by, through your reverse proxy.
      ACTUAL_HTTP_ALLOWED_HOSTS: mcp.example.com
    volumes:
      - ./config:/config:ro
      - ./data:/data
    tmpfs: /tmp
    read_only: true
    cap_drop: [ALL]
    security_opt: ["no-new-privileges:true"]
    ports:
      # This machine only: TLS is the reverse proxy's job.
      - "127.0.0.1:8080:8080"
    restart: unless-stopped
```

**Never give it a terminal:** no `tty: true`, no `docker run -t`. Its
log then goes to that terminal, and if nothing reads it the server
stops answering and doesn't end on `docker stop`
([decision 0012](docs/decisions/0012-stateless-http-on-node-http.md)).

**3. Make the tokens, then start it.** It doesn't start until there is
one:

```sh
docker compose run --rm -T actual-budget-mcp token create user-a --name "User A's laptop"
docker compose up -d
docker compose ps       # "healthy" after a few seconds
```

`token list` and `token revoke <id>` run the same way, whether or not
the server is up. Each runs as the `user` above, so the server can read
the file it leaves; don't run them as root. If it isn't healthy,
`docker compose logs` has the reason.

**The same without compose:**

```sh
abm() {
  docker run --user "$(id -u):$(id -g)" --read-only --tmpfs /tmp \
    --cap-drop ALL --security-opt no-new-privileges \
    -v "$PWD/config:/config:ro" -v "$PWD/data:/data" "$@"
}
image=ghcr.io/carlosrberto/actual-budget-mcp:0.1

abm --rm "$image" token create user-a --name "User A's laptop"
abm -d --name actual-budget-mcp --restart unless-stopped \
  -p 127.0.0.1:8080:8080 -e TZ=Etc/UTC \
  -e ACTUAL_HTTP_ALLOWED_HOSTS=mcp.example.com "$image"
docker exec actual-budget-mcp node dist/index.js token list
```

- **Healthy means that the server answers,** not that anyone's budget
  opens: a wrong key or an Actual that is down is that person's alone,
  and in the log.
- The variables in [Settings](#settings) work here too, with `-e`
  or `environment`. The image already sets the port, the address and the
  two files' paths.
- **Set `TZ` to where the people are** (`Europe/Lisbon`,
  `America/New_York`), as the server's day is what "today" and "this
  month" mean in the answers. A name it doesn't know is read as UTC.
- **To update,** change the tag if the minor version changed (the
  [releases](https://github.com/carlosrberto/actual-budget-mcp/releases)
  say what is new), then `docker compose pull && docker compose up -d`.
- **To check who built it:** each release carries an attestation that
  GitHub built it from this repository's `main`:

  ```sh
  gh attestation verify oci://ghcr.io/carlosrberto/actual-budget-mcp:0.1.0 \
    --repo carlosrberto/actual-budget-mcp \
    --signer-workflow carlosrberto/actual-budget-mcp/.github/workflows/image.yml \
    --source-ref refs/heads/main
  ```

  Keep the last line: it is what refuses an image made on another branch.
  A tag can be moved, so to run exactly what you checked, name it by its
  digest (`actual-budget-mcp@sha256:...`).

## License

[MIT](LICENSE).
