# 0048. The release publishes the npm package, and merging its pull request is the only approval

Date: 2026-12-30
Status: accepted; decided by the user

Supersedes in [0032](0032-an-npm-package-staged-by-the-release.md) the
staging, the approval on npmjs.com and the token for the first version. The
rest of it holds: the package's name, one file packed once and tested, after
the image, with provenance, and its dist-tags.

## Context

A release staged its package, and a maintainer approved it on npmjs.com with
2FA. That is a second approval of what the same person had just merged, and
until it came the image and the website had a version that npm didn't.

What the choice rests on, read on 2026-12-30 in npm's docs
([trusted publishers](https://docs.npmjs.com/trusted-publishers/),
[2FA for publishing](https://docs.npmjs.com/requiring-2fa-for-package-publishing-and-settings-modification/)),
in the source of npm 11.21.3, which the pinned Node bundles, and in GitHub's
docs:

- A trusted publisher has "Allowed actions". `npm stage publish` is always
  allowed; `npm publish` is a choice.
- "Require two-factor authentication and disallow tokens" is about tokens.
  A trusted publisher still publishes.
- An existing trusted publisher can't be changed, say the docs, and a new one
  expires unless it publishes within 2 days.
- Given a tarball, `npm publish` sends that file and runs none of its scripts.
- npm sends a package again after a 5xx or a lost answer. If the first one had
  gone in, the second is refused, and the command fails for a version that is
  published.
- "Re-run failed jobs" keeps the outputs of the jobs that passed, and doesn't
  run them again.

## Decision

**The last job of `package.yml` runs `npm publish`,** where it ran `npm stage
publish`. What protects it stays: the smoke test's own file, checked by its
SHA-256 just before; no dependency installed in that job; no cache; the
environment `npm`, which only `main` can use.

**npm has no token for this package,** and takes it only from this repository's
workflow in that environment. The workflow has no way to use a token.

**What npm shows decides whether it worked,** not only how the command ended.
The job asks npm for the version, for up to a few minutes, and compares its
hash with the file's. The table is a tested function
(`scripts/package-on-npm.ts`):

| `npm publish` | npm shows | the job |
| --- | --- | --- |
| passed | the version | passes |
| passed | nothing yet | passes, and says so |
| failed | this very file | passes, and says so |
| failed | nothing | fails; running it again is safe |
| either | another file | fails |

So a version already there is still refused before anything is packed, and a
job run again after a publish that worked finds it and passes.

**The dist-tag still comes from git's tags.** A release has its tag before its
package, so an older one published in between doesn't take `latest`. The run's
summary says that the version has it only when npm shows that; if not, it
names the one asked for.

## What this gives up

- **Whoever takes over the release workflow on `main` can publish a version,**
  to everyone who installs the package, with valid provenance. Before, they
  could only stage one.
- **Nobody looks at the package between its tests and npm.** A mistake that the
  tests miss is public at once. A version can't be replaced, and its number
  can't be used again: the next release mends it.
- **Merging the release PR is the last check by a person,** so what protects
  `main` protects npm.

## Alternatives

- **Keeping the approval.** Safer against a stolen workflow, for a step at each
  release that repeats the merge.
- **A required reviewer on the environment `npm`.** Still an approval, moved
  to GitHub, and an admin can bypass it.
- **Trusting npm's exit code alone.** Shorter, but a release that went out could
  look failed, and running it again would fail for ever.
- **Failing when npm doesn't show the version soon.** A good release would look
  failed because npm is slow.
- **Allowing `npm dist-tag` too,** to move a tag by a workflow. Nothing needs
  it.

## Consequences

- The package is on npm some minutes after the image. The website doesn't wait
  for it: for those minutes, or if npm fails, it names a version that npm
  doesn't have.
- The trusted publisher has to allow `npm publish` before the first release
  that works this way, or npm refuses it.
- Revisit if more people can merge to `main`, or if the package gets users for
  whom a stolen release would cost more than the step.
