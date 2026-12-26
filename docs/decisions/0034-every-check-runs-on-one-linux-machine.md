# 0034. Every check runs on one Linux machine, on amd64

Date: 2026-12-26
Status: accepted; decided by the user

Supersedes where the smoke tests run in
[0013](0013-releases-and-the-image.md) (the image, on each architecture)
and [0032](0032-an-npm-package-staged-by-the-release.md) (the npm package,
on Linux amd64 and arm64 and on macOS). The rest of both holds: what is
published is the image, and the file, that was tested.

## Context

The release of 0.6.0 published its image, and stopped before the npm
package: GitHub had no macOS runner free, and cancelled that job after 15
minutes without starting it. A release waits for every one of its tests, so
each kind of machine is one more that has to be there.

What the others add is small. The server is JavaScript, and what differs by
platform is mostly in its dependencies' compiled modules, which their own
projects build and test.

## Decision

**The image's and the package's smoke tests run on `ubuntu-latest` only,**
on every pull request and in a release, like the other checks.

**The image is still built for amd64 and arm64.** The arm64 one is published
without having been run.

**The docs say what is tested,** and that macOS and Linux on arm64 aren't.

## Alternatives

- **macOS on pull requests only.** A release wouldn't wait for it, but every
  pull request would.
- **macOS allowed to fail.** Nobody looks at a check that may be red.
- **arm64 kept for the image,** which is ours to build. Its runners were
  there; one machine for everything is simpler.

## Consequences

- What breaks only on macOS or on arm64 is found by whoever runs it there.
- The package's test needs no Docker, so it can be run by hand on a Mac
  (`test/README.md`).
- Revisit if something breaks on one of them alone.
