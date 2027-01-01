# Building it from source

For contributors, or to run a change of your own. To only use it, [run it
locally](setup/on-your-computer.md) instead. You need:

- **git;**
- **Node 26.** The repo's `.node-version` names the line for fnm,
  nodenv and similar, `package.json` pins it for Volta, and `mise.toml` for
  mise. So in this folder `node` is 26, and elsewhere it may not be;
- **pnpm.** A recent pnpm switches itself to the version this repo pins in
  `package.json`'s `packageManager` field. Without pnpm, or if yours doesn't
  switch, run `npx pnpm@<that version>` in place of `pnpm` below.

With [mise](https://mise.jdx.dev/), `mise install` in the clone gets that Node
and that pnpm. The file only names versions, so mise asks you to trust it only
in its paranoid mode. If it does, read the file, then run `mise trust`.

```sh
git clone https://github.com/carlosrberto/actual-budget-mcp.git
cd actual-budget-mcp
pnpm install --frozen-lockfile
pnpm build
```

The server is now `dist/index.js` in this folder. Keep the folder where it is:
your app runs the server from it.

## Run the tests

`pnpm test` runs all of them, and needs two things more:

- **Docker,** for a real Actual server in a container;
- **Chrome or Chromium,** for signing in with a passkey in a real browser. It
  runs without a window, with a profile of its own, and never touches yours. If
  it isn't found, set `CHROME` to its path.

`pnpm test:unit` runs the unit tests only, and needs neither.

## Use your build in an AI app

Connect your budget with `node dist/index.js setup`, and choose **None** when it
asks for the app: it would add the npm package instead. Then give your app the full path
of Node and that of `dist/index.js`. For Claude Code, in the server's folder:

```sh
claude mcp add --scope user actual-budget-mcp \
  -e ACTUAL_PRINCIPALS_FILE="$HOME/.config/actual-budget-mcp/principals.json" \
  -e ACTUAL_PRINCIPAL=user-a \
  -- "$(node -p process.execPath)" "$PWD/dist/index.js"
```

Don't use `command -v node` for the path: with Volta, asdf or mise that is a
small program that picks a Node per folder, and in a project with an older Node
the server would refuse to start.

## Update your build

In the same folder:

```sh
git pull
pnpm install --frozen-lockfile
pnpm build
```

Then restart your app. The configuration stays as it is.

## Build the image

In the same folder, `docker build -t actual-budget-mcp .`, and use that name as
the `image` in `compose.yaml`.
