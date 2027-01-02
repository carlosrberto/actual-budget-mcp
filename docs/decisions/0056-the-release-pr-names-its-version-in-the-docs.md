# 0056. The release PR names its version in the docs

Date: 2027-01-01
Status: accepted. Adds a third job that uses the app's key to the two of
[0014](0014-an-app-for-the-bots.md)

## Context

The guides name a version of the image, such as `actual-budget-mcp:0.1`: there is
no `latest` before 1.0 ([0013](0013-releases-and-the-image.md)). The website is
built from the release's tag ([0043](0043-the-website-is-built-from-the-docs-with-hugo.md)),
so the docs have to name the new version before the release PR is merged. Done by
hand, it is easy to forget, and then the website tells people to run an old
image with the new one's settings.

release-please can change files of our choice, but only whole versions (`0.1.2`),
on lines with a marker in them (`src/updaters/generic.ts`, at 17.13.1). The
guides name `0.1`, so that people get fixes, and a marker inside an example
would be copied with it.

## Decision

**A job of `release.yml` changes the docs in the release PR,** after
release-please has written it. `scripts/docs-version.ts` finds each
`actual-budget-mcp:` or `actual-budget-mcp@` followed by a version, and keeps how
exact it is. It leaves decision records, and everything for a pre-release.

- **It amends release-please's commit,** so the PR is still one commit, by the
  bot, however it is merged.
- **It makes its own token of the app's,** with `contents: write` alone, in the
  environment `bot`. The script it runs is `main`'s, not the PR branch's.
- **release-please always updates the PR** (`always-update`), and not only when
  the changelog changes. Otherwise a page added by a `docs` commit after the PR
  was opened would keep the old version.
- **It's a job apart from release-please's,** so that if it fails, a release
  being made goes on.

**A unit test fails when the docs don't name `package.json`'s version.** On
`main` both are the newest release; in the release PR, both are the next. So a
release PR whose docs weren't changed can't pass CI.

## Consequences

- Between releases, the docs on `main` name the newest release.
- Every push to `main` writes the release PR again, and its CI starts twice: for
  release-please's commit, which is canceled or fails on the docs, and then for
  the amended one.
- The PR's commit has no signature of GitHub's, which release-please's own has:
  git made it, in the job. No rule asks for one on that branch, and merging the
  PR makes a new commit.
- A page that names a version another way, in a sentence, isn't found. Pages name
  it only in an image's tag or a package's.
- A page can't name an older version in that form: the job would change it, and
  the test asks for it. An upgrade's steps say "from 0.1" in words.

## Alternatives

- **Only the test, and a person changes the docs.** Nothing to write to the PR,
  but each minor release waits for someone to do it.
- **A placeholder, filled in when the website is built.** The pages on GitHub
  would show the placeholder, in commands people copy.
- **`latest`.** A new minor version can need a change to the configuration, and
  would reach people unasked.
