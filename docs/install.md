# Homebrew and npm

The guide [Running it locally](setup/on-your-computer.md) already sets this up.
Use this page to update it or pick a version. For a server, use [the
container](container.md).

Both give the same server, and use the same files. Homebrew brings the Node it
needs, and changes version only when you say so. npm needs **Node 26** on your
computer, and can look for a new version at each start.

Each release is tested on Linux, on amd64 with glibc. macOS and Linux on arm64
should work the same, but no release is tested there. Windows is untested, and
Homebrew doesn't run on it.

## Update it

**Homebrew**

```sh
brew update && brew upgrade actual-budget-mcp
```

**npm**

```sh
npx -y -p @carlosrberto/actual-budget-mcp@latest true
```

Then restart your AI app. With Homebrew, do it right away: the upgrade removes
the version that the app is still running, and it can't read your budget until
it starts the new one.

**Before 1.0, a new minor version (the second number) can need a change to your
configuration.** The
[releases](https://github.com/carlosrberto/actual-budget-mcp/releases) say so.
A plain `brew upgrade`, for everything you have, brings it too. You can stay on
[the version you have](#stay-on-a-version), or [choose
one](#choosing-a-version) with npm.

## With Homebrew

The formula is in the maintainer's own
[tap](https://github.com/carlosrberto/homebrew-tap), not in Homebrew's. It
installs an archive from the release, with the dependencies that release was
tested with, and Homebrew's `node@26`. Use the full name to install it,
`carlosrberto/tap/actual-budget-mcp`: that is how Homebrew knows you trust this
formula. After that, `actual-budget-mcp` is enough.

### Stay on a version

```sh
brew pin actual-budget-mcp
```

`brew upgrade` then leaves it as it is, fixes included, until you run `brew
unpin actual-budget-mcp`. Homebrew has only the newest release: for an older one,
use npm.

## With npm

You need **Node 26** (`node --version`). With any other version the server
refuses to start, and says why. If you need another Node too, a version manager
can keep both. Then start the server with that Node's full path, as [the
guide](setup/on-your-computer.md#your-ai-app) does.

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

The guides use `@latest`, so you always get the newest release. To avoid
surprises, name a version instead:

| version | what you get |
| --- | --- |
| `@carlosrberto/actual-budget-mcp@latest` | the newest release, checked at each start |
| `@carlosrberto/actual-budget-mcp@0.11` | the newest release of that minor version, with its latest fixes |
| `@carlosrberto/actual-budget-mcp@0.11.0` | that release, always |

If you named a version, change it in your app's configuration to update it. In
Claude Code or Codex, [remove it](setup/on-your-computer.md#uninstall) and add it
again.

### Good to know

- **`npx` doesn't work in a clone of this repository.** There it takes the name
  for the folder's own project, and fails with `command not found`: use [your
  own build](building.md).
- **Its dependencies aren't locked.** The ones it names are pinned to the
  versions tested, but what those depend on is chosen when you install it.
  Homebrew's and the [container](container.md)'s are the ones that were tested.
- **To check where it came from,** each version's page on npm shows the commit
  and the workflow that made it (its provenance). To verify the signatures of
  what you installed, in an empty folder:

  ```sh
  npm init -y && npm install @carlosrberto/actual-budget-mcp@latest
  npm audit signatures
  ```
