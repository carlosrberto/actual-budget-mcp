# Installing it

For stdio, or to run it over HTTP without a container. Install it
[from npm](#from-npm), or [build it from the source](#from-the-source).

Either way you need **Node 26** (`node --version`); on any other line it
refuses to start, and says why. If your system has another Node, a version
manager installs 26 beside it. Then start the server with that Node, or
with the `npx` beside it and that Node's folder first in `PATH`, as
[the `stdio` page](auth/stdio.md#set-it-up) says.

Each release is tested on Linux, on amd64 with glibc. macOS and Linux on
arm64 should work the same, but no release is tested there. Windows is
untested.

## From npm

The package is
[`@carlosrberto/actual-budget-mcp`](https://www.npmjs.com/package/@carlosrberto/actual-budget-mcp),
from 0.6.0 on. There is nothing to install by hand: `npx`, which comes with
Node, downloads it the first time and runs it. For Claude Code, go on to
[its page](clients/claude-code.md#over-stdio-for-yourself).

**Name the minor version,** as in `@carlosrberto/actual-budget-mcp@0.7`:
before 1.0, a new minor version may need a change of yours.

| you write | you get |
| --- | --- |
| `…/actual-budget-mcp@0.7` | the newest release of 0.7: `npx` asks npm at each start, and downloads a new one |
| `…/actual-budget-mcp@0.7.0` | that release, always, with nothing to ask npm once it is downloaded |
| `…/actual-budget-mcp` | the newest one, whatever it changes |

**Download it ahead,** and check your Node at the same time. The first
download is large, and a client may give up waiting for it:

```sh
npx -y -p @carlosrberto/actual-budget-mcp@0.7 node --version
```

It should print a version that starts with `v26`.

**To update it** to a new minor version, put it in your client's
configuration, then restart the client. With `@0.7`, a fix comes by itself
at the next start. With [the page](enrolling.md), back its database up
first: see [before upgrading](enrolling.md#before-upgrading).

**The other commands** are there too: where these docs say
`node dist/index.js token list`, run
`npx -y @carlosrberto/actual-budget-mcp@0.7 token list`. To serve several
people over HTTP, [the container](container.md) is the better way.

- **Not in a clone of this repository:** there `npx` takes the name for the
  folder's own project, and fails with `command not found`.
- **Its dependencies aren't locked.** The ones it names are pinned to the
  versions tested, but what those depend on is chosen when you install
  it. The [container](container.md) has the exact tree that was tested.
- **To check where it came from:** each version's page on npm shows the
  commit and the workflow that made it (its provenance). To verify the
  signatures of what you installed, in an empty folder:

  ```sh
  npm init -y && npm install @carlosrberto/actual-budget-mcp@0.7
  npm audit signatures
  ```

## From the source

To change it, or to run it without npm. You need:

- **Node 26,** as above. The repo's `.node-version` names the line for fnm,
  nodenv and similar, `package.json` pins it for Volta, and `mise.toml` for
  mise, so in this folder `node` is 26, and elsewhere it may not be.
- **pnpm.** A recent pnpm switches itself to the version this repo
  pins in `package.json`'s `packageManager` field. Without pnpm, or if
  yours doesn't switch, run `npx pnpm@<that version>` in place of
  `pnpm` in the commands below.
- **git.**

With [mise](https://mise.jdx.dev/), `mise install` in the clone gets that
Node and that pnpm. The file only names versions, so mise asks to trust it
in its paranoid mode alone: read it, then run `mise trust`.

```sh
git clone https://github.com/carlosrberto/actual-budget-mcp.git
cd actual-budget-mcp
pnpm install --frozen-lockfile
pnpm build
```

The server is now `dist/index.js` in this folder. Keep the folder where
it is: your client runs the server from it.

**To update it,** in the same folder, then restart your client, or the
server over HTTP. The configuration stays as it is. With
[the page](enrolling.md), back its database up first: see
[before upgrading](enrolling.md#before-upgrading).

```sh
git pull
pnpm install --frozen-lockfile
pnpm build
```
