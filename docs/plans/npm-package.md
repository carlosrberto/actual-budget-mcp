# An npm package, from the same release as the image

Status: in progress. Built, reviewed and released: 0.6.0 was staged with the
token, 0.7.0 by the release itself, without one. Left: starting it with `npx`
from Claude Code, and seeing `package.yml` refuse a tag that is on npm
([#31](https://github.com/carlosrberto/actual-budget-mcp/issues/31))
Updated: 2026-12-26

## What it builds, and why

`@carlosrberto/actual-budget-mcp` on npm, so that one person over stdio
needs no clone and no build: `npx -y @carlosrberto/actual-budget-mcp` in
their client's configuration. The run that publishes a release's image
then stages the package, from the same commit, with provenance; a
maintainer approves it on npmjs.com. The choices are
[decision 0032](../decisions/0032-an-npm-package-staged-by-the-release.md).

## Out of scope

- **Windows.** Untested, and the docs say so.
- **A locked dependency tree** for whoever installs it (0032).
- **Replacing the image.** For several people over HTTP it stays the way
  to run the server.

## The order of the work

1. **The package:** the scoped name, `bin`, `files`, `repository` and the
   rest in `package.json`, and the shebang on `src/index.ts`.
2. **Its smoke test,** `test/package/`: the packed tarball, installed with
   npm as a user would, against a seeded Actual. CI runs it on every pull
   request, on Linux amd64.
3. **`package.yml`,** reusable and startable by hand: check, pack, smoke
   test, stage. `release.yml` calls it after the image.
4. **The docs.**
5. **The first version,** and the trusted publishers: the maintainer's
   steps, in [releasing.md](../releasing.md#the-npm-package-once).

## Done means

- Merging a release PR publishes the image and stages the package from the
  same commit; a failure before that ships neither.
- The approved version has provenance, `npm audit signatures` passes on
  it, tokens are disallowed on the package, and no npm token is left in
  the repository.
- `npx -y` serves over stdio on the runner, and CI tests the packed
  tarball on every pull request.
- `package.yml` started by hand for a released tag without a package
  stages it, and refuses one that has it.

What only a real release can show: that npm takes the staged tarball with
the token, then by OIDC alone, and the provenance on the approved version.
And only once it is on npm: Claude Code starting it with `npx`, which
`docs/clients/claude-code.md` says wasn't tried.
When it has, this file is deleted.
