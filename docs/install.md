# Run it from npm or from source

The guide [On your computer](setup/on-your-computer.md) already sets this up.
Use this page to update it, pick a version, or run it [from
source](#from-the-source).

You need **Node 26** (`node --version`). On any other line the server refuses
to start, and says why. If your system has another Node, a version manager
installs 26 beside it. Then start the server with that Node's full path, as
[the guide](setup/on-your-computer.md#6-add-it-to-your-ai-app) does.

Each release is tested on Linux, on amd64 with glibc. macOS and Linux on arm64
should work the same, but no release is tested there. Windows is untested.

## From npm

The package is
[`@carlosrberto/actual-budget-mcp`](https://www.npmjs.com/package/@carlosrberto/actual-budget-mcp),
from 0.6.0 on. `npx`, which comes with Node, downloads it the first time and
runs it.

**On a slow connection, download it ahead.** The first download is large, and
an app may give up waiting for it: Claude Code waits 30 seconds. This
downloads the server now, and does nothing else:

```sh
npx -y -p @carlosrberto/actual-budget-mcp@latest true
```

### Choosing a version

The guides use `@latest`, so you always get the newest release. Before 1.0, a
new release can need a change to your configuration: the
[releases](https://github.com/carlosrberto/actual-budget-mcp/releases) say so.
To avoid surprises, name a version instead:

| version | what you get |
| --- | --- |
| `@latest` | the newest release, checked at each start |
| `@0.8` | the newest 0.8 release: fixes, but no new minor version |
| `@0.8.0` | exactly that release |

### Update it

With `@latest`, restart your AI app. If you named a version, change it in your
app's configuration first. In Claude Code or Codex, [remove
it](setup/on-your-computer.md#uninstall) and add it again.

With [the enrollment page](enrolling.md), back its database up first: see
[before upgrading](enrolling.md#before-upgrading).

### Good to know

- **The other commands are there too.** Where these docs say `node
  dist/index.js token list`, run `npx -y @carlosrberto/actual-budget-mcp@latest
  token list`.
- **For several users over HTTP,** [the container](container.md) is the
  better way.
- **Not in a clone of this repository.** There `npx` takes the name for the
  folder's own project, and fails with `command not found`.
- **Its dependencies aren't locked.** The ones it names are pinned to the
  versions tested, but what those depend on is chosen when you install it. The
  [container](container.md) has the exact tree that was tested.
- **To check where it came from,** each version's page on npm shows the commit
  and the workflow that made it (its provenance). To verify the signatures of
  what you installed, in an empty folder:

  ```sh
  npm init -y && npm install @carlosrberto/actual-budget-mcp@latest
  npm audit signatures
  ```

## From the source

To change it, or to run it without npm. You need:

- **git;**
- **Node 26,** as above. The repo's `.node-version` names the line for fnm,
  nodenv and similar, `package.json` pins it for Volta, and `mise.toml` for
  mise. So in this folder `node` is 26, and elsewhere it may not be;
- **pnpm.** A recent pnpm switches itself to the version this repo pins in
  `package.json`'s `packageManager` field. Without pnpm, or if yours doesn't
  switch, run `npx pnpm@<that version>` in place of `pnpm` below.

With [mise](https://mise.jdx.dev/), `mise install` in the clone gets that Node
and that pnpm. The file only names versions, so mise asks to trust it in its
paranoid mode alone: read it, then run `mise trust`.

```sh
git clone https://github.com/carlosrberto/actual-budget-mcp.git
cd actual-budget-mcp
pnpm install --frozen-lockfile
pnpm build
```

The server is now `dist/index.js` in this folder. Keep the folder where it is:
your app runs the server from it.

### Use your build in an AI app

Follow [On your computer](setup/on-your-computer.md), with your build in place
of `npx`: in step 5, `node dist/index.js`, and in step 6, the full path of
Node and that of `dist/index.js`. For Claude Code, in the server's folder:

```sh
claude mcp add --scope user actual-budget-mcp \
  -e ACTUAL_PRINCIPALS_FILE="$HOME/.config/actual-budget-mcp/principals.json" \
  -e ACTUAL_PRINCIPAL=user-a \
  -- "$(node -p process.execPath)" "$PWD/dist/index.js"
```

Not `command -v node`: with Volta, asdf or mise that is a small program that
picks a Node per folder, and in a project with an older Node the server would
refuse to start.

### Update your build


Back the database up first if you have [the enrollment
page](enrolling.md) ([before upgrading](enrolling.md#before-upgrading)). Then,
in the same folder:

```sh
git pull
pnpm install --frozen-lockfile
pnpm build
```

Then restart your app, or the server over HTTP. The configuration stays as it
is.
