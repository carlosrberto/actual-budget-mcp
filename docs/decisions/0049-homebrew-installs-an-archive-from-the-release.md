# 0049. Homebrew installs an archive attached to the release, from the maintainer's tap

Date: 2026-12-30
Status: accepted; decided by the user

## Context

To run the server on their own computer, a person needs Node 26. Getting it, and
keeping it where an AI app finds it, is the hardest step of the guide, and an
upgrade of Node can break an app that worked. `npx` also asks npm for a newer
version at each start, and resolves the dependencies of the dependencies on the
day it installs.

What limits the choices, read on 2026-12-30 in Homebrew's source (7.0.24) and
docs, in the tap (`carlosrberto/homebrew-tap`), and tried in a container:

- A formula of a person's own tap is loaded only once it is trusted. Installing
  it by its full name, `carlosrberto/tap/actual-budget-mcp`, trusts that one.
- The tap has a workflow, Bump, that checks out an app at a tag, runs the app's
  own script and commits the formula it prints.
- `node@26` is an alias of the formula `node` while Node 26 is the newest line.
  What follows from that is [below](#node26-is-an-alias-for-now).
- An upgrade removes the folder of the version before (`Cellar/<name>/<version>`)
  and moves the link `opt/<name>`.

## Decision

**A second way to install it, beside npm, on a person's own computer.** Homebrew
brings Node, and the app is given one path that no upgrade changes. npm stays,
for whoever has no Homebrew or wants an exact version. A server still runs the
container.

**The formula installs an archive that the release makes:** the compiled server
and its production dependencies, as `pnpm-lock.yaml` pins them. Installing only
unpacks it. One archive serves macOS and Linux, on both processors, as
better-sqlite3, the one compiled dependency, has a binary for each in its
package; the formula keeps the one it needs.

**What nothing can load is left out,** by a rule and not a list
(`scripts/archive-files.ts`): a package goes when no JavaScript that stays has
its name in quotes. Actual's library is one file that has its dependencies inside
it, and installs them again for its browser half. With them go source maps, type
declarations, better-sqlite3's source in C, and its binaries for Windows and
musl. Licences stay, those of the packages left out too, as that one file has
code of theirs. It is 13 MB to download, where all of it would be 49. The rule
keeps some code that never runs, about half of the 62 MB unpacked: a name in
quotes anywhere is enough to stay, as with HyperFormula and date-fns.

**The formula's licence is MIT and GPL-3.0-only.** The server is MIT, and
HyperFormula, inside Actual's own bundle and as a package, is GPL-3.0-only.

**The release attaches the file it tested,** after the image, in a workflow of
its own (`homebrew.yml`) with the care of `package.yml` (0032): built once, at the
release's commit, with no cache; tested unpacked, against a real Actual; and
checked by its SHA-256 before it goes. An archive that is attached is never
replaced, as people's formulas have its checksum. Nothing waits for this
workflow: if it fails, npm and the website go on.

**The last job starts Bump,** only for the newest full release, by the rule the
website has (`scripts/newest-release.ts`). It asks again each time it runs, so an
old run started again doesn't put an old version back.

**The key that starts Bump is in the environment `homebrew`,** which only `main`
can use, and the app's ID is a repository variable, as for the bots (0014). The
caller passes the secret by its name, or it would be empty (0032).

**The command starts Node by `opt/node@26`,** and an app is given
`opt/actual-budget-mcp/bin/actual-budget-mcp`. Not the link in Homebrew's `bin`:
`npm install --global` with Homebrew's Node puts a command of the same name
there. `setup` knows a Homebrew installation by its own path, and gives apps that
command with no `npx` and no `PATH`.

## node@26 is an alias, for now

Homebrew's `node` is Node 26, and `node@26` another name for it, until Node 27
comes out, about April 2027. Then `node` moves to 27, and `node@26` becomes a
formula of its own.

- **Now,** `depends_on "node@26"` installs `node`, and Homebrew links `opt/node@26`
  to it, beside `opt/node`. In a formula, `Formula["node@26"].opt_bin` gives
  `opt/node`, which would go on to 27 by itself, so ours writes the name out.
- **`brew audit --strict` passes.** Only in homebrew-core is an alias as a
  dependency a problem ("use the canonical name").
- **When `node` moves to 27,** upgrading it removes the link `opt/node@26`
  (`Keg#remove_old_aliases`), and nothing installs the new `node@26`: Homebrew
  upgrades what depends on `node` only if that is out of date itself. **An
  installed server then doesn't start** until it is reinstalled or upgraded,
  either of which installs `node@26`. A formula with an alias that moved, in a
  tap made for it, did exactly this.
- So the command says what to run when that Node is gone, and `docs/releasing.md`
  asks for a release right after the move, which mends it with `brew upgrade`.

Depending on `node` instead would leave the same people with a Node that the
server refuses (0008), and no way back.

## What a leaked key reaches

The app is installed on the tap only, and may only read and write its Actions.
With the key, someone can:

- start Bump for any app of the tap and any of its tags: an older version for
  those who install it next, until Bump runs again;
- cancel runs, delete their logs, and turn the tap's workflows off.

They can't push to the tap, choose what a formula says, or do anything in this
repository. A formula comes from the script at a release's tag here, so changing
it needs write access here too. Whoever had both could tag a commit of their own,
make a release of it and have Bump write its formula: Bump doesn't check, as
`homebrew.yml` does, that the commit is on `main`.

## What this gives up

- **Nobody tries the formula before people get it.** The release tests the
  archive; the tap installs nothing. A mistake in the formula is found by the
  first person, and mended by the next release.
- **No provenance that a person can check.** npm's package and the image have it.
  Here the checksum in the tap says that the file is the one Bump saw.
- **No older versions:** the tap has one formula, the newest.
- **A plain `brew upgrade` brings a new minor version,** which before 1.0 may
  need a change. `brew pin` stops it, fixes included.
- **One more key to keep.**

## Alternatives

- **Installing npm's tarball,** as Homebrew's docs suggest for Node programs. It
  is small and there already, but npm would then resolve the dependencies on each
  computer: not the versions tested, and a download from npm at install.
- **Homebrew's own repository.** It asks for a project that is well known, and
  builds from source.
- **A file per platform, or one executable with Node in it.** Four files to test
  instead of one, and Node's fixes would wait for our releases.
- **The tap's own `homebrew.yml`, on the release's publication.** It runs before
  the archive is attached.
- **The whole tree, with nothing left out.** Four times the download, for code
  that can't run.
- **A list of what to leave out.** Shorter, and wrong after some update without
  anyone seeing it.

## Consequences

- An update of a dependency changes what is left out by itself. The archive's
  test, on every pull request, opens a budget with what is left.
- With an app still running, an upgrade removes the server's files under it: the
  app has to be restarted, and the docs and the formula say so.
- Revisit when Homebrew's `node` moves to 27, and when the server moves to another
  line of Node (0008): `node@26` in `scripts/formula.sh` moves with it, and a
  test fails until it does.
