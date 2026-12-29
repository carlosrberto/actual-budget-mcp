# The npm package

The guide [On your computer](setup/on-your-computer.md) already sets this up.
Use this page to update it or pick a version. For a server, use [the
container](container.md).

You need **Node 26** (`node --version`). On any other line the server refuses
to start, and says why. If your system has another Node, a version manager
installs 26 beside it. Then start the server with that Node's full path, as
[the guide](setup/on-your-computer.md#6-add-it-to-your-ai-app) does.

Each release is tested on Linux, on amd64 with glibc. macOS and Linux on arm64
should work the same, but no release is tested there. Windows is untested.

## The package

It is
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

### Good to know

- **Not in a clone of this repository.** There `npx` takes the name for the
  folder's own project, and fails with `command not found`: use [your own build](building.md).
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
