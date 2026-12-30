# 0032. The npm package is staged by the release, after the image, and a person approves it

Date: 2026-12-24
Status: accepted
Where the smoke test runs superseded by
[0034](0034-every-check-runs-on-one-linux-machine.md): on Linux amd64 only.
The staging and the approval superseded by
[0048](0048-the-release-publishes-the-npm-package.md): the release publishes
the package.

## Context

One person over stdio had to clone the repository and build it. An npm
package makes that one line in their client's configuration. It is also a
second thing a release publishes, to people who run it with their Actual
key in its environment.

What limits the choices, read on 2026-12-24 in npm's docs
([staged publishing](https://docs.npmjs.com/staged-publishing/),
[trusted publishers](https://docs.npmjs.com/trusted-publishers/),
[access tokens](https://docs.npmjs.com/about-access-tokens/)), in the
source of npm 11.21.3, which the pinned Node bundles, and in GitHub's docs:

- `actual-budget-mcp` is taken on npm, by something unrelated.
- A version is forever: its number can't be used again, even unpublished.
- npm can **stage** a version: it is uploaded, and nobody can install it
  until a maintainer approves it with 2FA. Its dist-tag is chosen when it
  is staged and can't be changed after.
- With **trusted publishing**, GitHub's OIDC identity replaces a token. npm
  checks the name of the workflow that *started* the run, so a workflow
  called from `release.yml` counts as `release.yml`.
- A trusted publisher is added to a package that exists, so the first
  version needs something else. One that doesn't publish within two days
  expires.
- A secret of an environment is empty in a reusable workflow, without an
  error, unless the caller passes it by name.
- GitHub's macOS runners on arm64 can't run containers.

## Decision

**The package is `@carlosrberto/actual-budget-mcp`.** Its command, the
image and the server's name in a client stay `actual-budget-mcp`.

**The release stages it after the image is tagged,** in the same run and
from the same commit. A release whose image fails ships nothing. The
workflow (`package.yml`) can also be started by hand for a tag whose
package is missing, as the image's can.

**A person approves every version, on npmjs.com, with 2FA.** The approval
of a pull request covers the merge; nothing after it pauses, and an admin
can bypass it. So a stolen workflow identity can stage a version, but not
publish one. The trusted publishers allow staging only.

**What is staged is the file that was tested.** One job packs the tarball,
the smoke test installs that file on each platform, and the last job
checks its SHA-256 before staging it. That job installs no dependency, as
it is the only one with an identity npm accepts. The smoke jobs run what
npm resolves that day, and can reach nothing: they have no secret, and no
job of `package.yml` reads or writes GitHub's cache, which every job on
`main` shares and which could otherwise carry a changed dependency into
what is packed.

**One step signs in both ways.** npm tries OIDC first, and falls back to a
configured token when there is no trusted publisher (`lib/utils/oidc.js`,
npm 11.21.3). The step gives it a token only if the environment `npm` has
the secret `NPM_STAGE_TOKEN`. The first version is staged with it: a
granular token with "Read and write (stage only)" and no "Bypass 2FA",
which can't publish. With the trusted publisher added and the
secret deleted, the same step signs in by OIDC alone. While the secret is
there, each run warns.

**Provenance is asked for, not left to npm.** npm adds it by itself only
when OIDC signed in. With `--provenance` the first version has it too, and
a version that can't have it fails.

**The dist-tag** is `latest` for the newest release, `next` for a
pre-release, and `older` for either when a newer one is there, so that it
never takes `latest` or `next` back. It is a tested function
(`scripts/package-tag.ts`), over git's tags: npm doesn't show a version
that waits for approval.

**The dependency tree is published as it is,** with no
`npm-shrinkwrap.json`. The direct dependencies are pinned exactly; what
they depend on resolves when someone installs it, so it isn't pinned to
the versions tested here. Who wants a fixed tree runs the image.

**The smoke test runs on Linux amd64 and arm64, and on macOS,** where most
stdio users are. It starts Actual's server from its own npm package, at
the version the other tests run in a container, so that the same test
runs on the three. Windows is untested, and the docs say so.

**Node 26 only,** as everywhere (0008). npm only warns about `engines`; the
server itself refuses another Node, and says why.

## Alternatives

- **Publishing directly from the workflow.** One manual step fewer per
  release, and whoever takes over the workflow can publish.
- **The first version from a laptop.** No token in GitHub for a day, but a
  package without provenance, from a machine that isn't the workflow.
- **npm and the image in parallel.** Faster by minutes; a failed image
  would leave a version on npm that has none, for ever.
- **An `npm-shrinkwrap.json`.** npm can't read pnpm's lockfile, so the tree
  would be npm's own, fixed but not the one tested.
- **Containers for the smoke test on Linux, something else on macOS.** Two
  ways to start Actual in one test, and the one developers run would not
  be the one most of CI runs.
- **`actions/setup-node`'s `registry-url`,** which writes npm's
  configuration. It always names a token, there or not. Ours names one
  only when there is one.

## Consequences

- A release has one more manual step, and the package comes later than the
  image. Versions that wait are approved oldest first: npm moves `latest`
  at the approval.
- A version that was staged and rejected, or that waits, isn't seen by the
  workflow's check, which reads what is published. npm refuses a second
  one with the same number when it is staged.
- Staging the first version makes npm publish an empty `0.0.0-stage`.
- The attested commit is the one the workflow ran on, as for the image
  (0013).
- Installed from npm and serving over HTTP with the enrollment page on, the
  server's log has Node's one text line about `node:sqlite`, which the
  image silences (0020).
- Revisit if npm lets a trusted publisher be added before a package exists.
