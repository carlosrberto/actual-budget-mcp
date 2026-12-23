# Building it from the source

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
