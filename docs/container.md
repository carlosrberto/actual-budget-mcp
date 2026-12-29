# Running it as a container

The image runs the server over HTTP, on port 8080: several people, a token
each, or [signing in](auth/oidc.md#set-it-up). For stdio,
[run it from npm](install.md#from-npm).

Each release is published as `ghcr.io/carlosrberto/actual-budget-mcp`,
from 0.1.0 on, for amd64 and arm64 (tested on amd64), under its exact
version (`0.7.0`) and its minor one (`0.7`, which moves to each fix).
There is no `latest`: before 1.0, a new minor version may need a change
of yours.
To build one yourself instead, in this repository's folder:
`docker build -t actual-budget-mcp .`, and use that name below.

| in the container | what | mount it |
| --- | --- | --- |
| `/config` | `principals.json`, and the secret files it names | read-only |
| `/data` | `tokens.json`, made by the `token` command; the database, with [the page](enrolling.md#in-the-container) on | the folder, writable: the command replaces the file |
| `/tmp` | each read's copy of the budget, removed when it ends | in memory (`tmpfs`), so a budget is never on disk |

Everything else can be read-only.

**1. Make the two folders,** as the user the server will run as, and
save each person's [Actual API key](actual-key.md) in a file of its
own. This asks for it without showing it:

```sh
mkdir -p -m 700 config config/secrets data
{
  printf "User A's Actual API key: "; IFS= read -rs key; echo
  (umask 077; printf '%s' "$key" > config/secrets/user-a-actual-key)
  unset key
}
```

Then write `config/principals.json` (see
[Several people](principals.md)), with paths relative to it, such as
`"apiKeyFile": "secrets/user-a-actual-key"`. Its `serverUrl` is Actual's
address *from the container*, where `localhost` is the container itself.

**2. Write `compose.yaml`** next to them:

```yaml
services:
  actual-budget-mcp:
    image: ghcr.io/carlosrberto/actual-budget-mcp:0.7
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
([decision 0012](decisions/0012-stateless-http-on-node-http.md)).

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
image=ghcr.io/carlosrberto/actual-budget-mcp:0.7

abm --rm "$image" token create user-a --name "User A's laptop"
abm -d --name actual-budget-mcp --restart unless-stopped \
  -p 127.0.0.1:8080:8080 -e TZ=Etc/UTC \
  -e ACTUAL_HTTP_ALLOWED_HOSTS=mcp.example.com "$image"
docker exec actual-budget-mcp node dist/index.js token list
```

- **Healthy means that the server answers,** not that anyone's budget
  opens: a wrong key or an Actual that is down is that person's alone,
  and in the log.
- The variables in [Settings](settings.md) work here too, with `-e`
  or `environment`. The image already sets the port, the address and the
  two files' paths.
- **Set `TZ` to where the people are** (`Europe/Lisbon`,
  `America/New_York`), as the server's day is what "today" and "this
  month" mean in the answers. A name it doesn't know is read as UTC.
- **To update,** change the tag if the minor version changed (the
  [releases](https://github.com/carlosrberto/actual-budget-mcp/releases)
  say what is new), then `docker compose pull && docker compose up -d`.
  With [the page](enrolling.md), back its database up first:
  [before upgrading](enrolling.md#before-upgrading).
- **To check who built it:** each release carries an attestation that
  GitHub built it from this repository's `main`:

  ```sh
  gh attestation verify oci://ghcr.io/carlosrberto/actual-budget-mcp:0.7.0 \
    --repo carlosrberto/actual-budget-mcp \
    --signer-workflow carlosrberto/actual-budget-mcp/.github/workflows/image.yml \
    --source-ref refs/heads/main
  ```

  Keep the last line: it is what refuses an image made on another branch.
  A tag can be moved, so to run exactly what you checked, name it by its
  digest (`actual-budget-mcp@sha256:...`).
