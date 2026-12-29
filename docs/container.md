# The container image

The server guides, [with access tokens](setup/tokens.md) or [with
sign-in](setup/sign-in.md), already set this up. Use this page to [update
it](#update-it), pick a version, or run it without compose.

The image runs the server over HTTP, on port 8080. On your own computer you
don't need it: [follow this instead](setup/on-your-computer.md).

## The image

Each release is published as `ghcr.io/carlosrberto/actual-budget-mcp`, from
0.1.0 on, for amd64 and arm64 (tested on amd64).

| tag | what you get |
| --- | --- |
| `actual-budget-mcp:0.8` | the newest release of that minor version: it moves to each fix |
| `actual-budget-mcp:0.8.0` | that release, always |

There is no `latest`: before 1.0, a new minor version may need a change of
yours.

## Volumes

| in the container | what | mount it |
| --- | --- | --- |
| `/config` | the secret files, with `principals.json` (access tokens) or the sealing key and the page's settings (sign-in) | read-only |
| `/data` | `tokens.json`, made by the `token` command; the database, with [the enrollment page](enrolling.md#in-the-container) on | the folder, writable: the command replaces the file |
| `/tmp` | each read's copy of the budget, removed when it ends | in memory (`tmpfs`), so a budget is never on disk |

Everything else can be read-only.

- **Run it as the account that owns those folders:** `user:` in compose, or
  `--user`. The server and the `token` command then read each other's files.
  Not as root.
- **Paths in `principals.json`** are relative to it, such as
  `secrets/user-a-actual-key`.
- **`serverUrl` is Actual's address from the container,** where `localhost` is
  the container itself. [What to
  use](setup/tokens.md#if-actual-runs-on-the-same-machine) when Actual is on
  the same machine.

> [!WARNING]
> **Never give it a terminal:** no `tty: true`, no `docker run -t`. Its log
> then goes to that terminal, and if nothing reads it the server stops
> answering and doesn't end on `docker stop` ([decision
> 0012](decisions/0012-stateless-http-on-node-http.md)).

## Settings

Every variable in [Settings](settings.md) works here too, under `environment`
or with `-e`. The image already sets the port, the address and the paths of
`principals.json` and `tokens.json`.

**Set `TZ` to where the users are** (`Europe/Lisbon`, `America/New_York`).
The server's day is what "today" and "this month" mean in the answers, and
without `TZ` it is UTC's. A name it doesn't know is read as UTC.

## Everyday commands

In the folder of `compose.yaml`:

| to | run |
| --- | --- |
| see whether it runs | `docker compose ps` |
| read its log | `docker compose logs actual-budget-mcp` |
| take a change to `principals.json`, if you have one | `docker compose restart actual-budget-mcp` |
| take a change to `compose.yaml` | `docker compose up -d` |
| make, list or revoke tokens | `docker compose run --rm -T actual-budget-mcp token list`, whether or not the server is up ([the others](auth/tokens.md#make-list-and-revoke-tokens)) |

**Healthy only means the server is running.** Problems with a user's budget,
such as a wrong key, are in the log.

## Update it

1. Read the
   [releases](https://github.com/carlosrberto/actual-budget-mcp/releases),
   which say what is new.
2. If your server uses sign-in, [back up its
   database](enrolling.md#backing-up) first
   ([why](enrolling.md#before-upgrading)).
3. If the minor version changed, change the tag in `compose.yaml`.
4. Get it and start it:

   ```sh
   docker compose pull actual-budget-mcp
   docker compose up -d
   ```

## Without compose

For a server [with access tokens](setup/tokens.md). This defines a short name,
`abm`, for the options that every command shares. Run it in the folder that
has `config` and `data`.

```sh
abm() {
  docker run --user "$(id -u):$(id -g)" --read-only --tmpfs /tmp \
    --cap-drop ALL --security-opt no-new-privileges \
    -v "$PWD/config:/config:ro" -v "$PWD/data:/data" "$@"
}
image=ghcr.io/carlosrberto/actual-budget-mcp:0.8

abm --rm "$image" token create user-a --name "User A's laptop"
abm -d --name actual-budget-mcp --restart unless-stopped \
  -p 127.0.0.1:8080:8080 -e TZ=Etc/UTC \
  -e ACTUAL_HTTP_ALLOWED_HOSTS=mcp.example.com "$image"
docker exec actual-budget-mcp node dist/index.js token list
```

## Verify the image

Each release carries an attestation that GitHub built it from this
repository's `main`:

```sh
gh attestation verify oci://ghcr.io/carlosrberto/actual-budget-mcp:0.8.0 \
  --repo carlosrberto/actual-budget-mcp \
  --signer-workflow carlosrberto/actual-budget-mcp/.github/workflows/image.yml \
  --source-ref refs/heads/main
```

Keep the last line: it is what refuses an image made on another branch. A tag
can be moved, so to run exactly what you checked, name it by its digest
(`actual-budget-mcp@sha256:...`).

## Build it yourself

In this repository's folder, `docker build -t actual-budget-mcp .`, and use
that name as the `image`.
