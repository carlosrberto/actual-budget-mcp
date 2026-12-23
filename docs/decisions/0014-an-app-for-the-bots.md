# 0014. Renovate and release-please run as our own GitHub App

Date: 2026-12-22
Status: accepted

## Context

Two programs write to this repository: release-please (the release pull
request, the tag, the GitHub Release;
[0013](0013-releases-and-the-image.md)) and Renovate (dependency
updates). release-please used the workflow's own `GITHUB_TOKEN`, and
GitHub holds the CI of a pull request made with that token until someone
approves it, at every push to it. Renovate was Mend's hosted app: a third
party with write access to the code and the workflows.

## Decision

**A GitHub App of our own, `actual-budget-mcp-bot`,** installed on this
repository only, with no webhook. Both run in this repository's
workflows, `release.yml` and `renovate.yml`, and act as it.

**Each run makes its own token.** `actions/create-github-app-token` signs
in with the app's key and asks for a token for this repository, with only
the permissions that job names. It lasts an hour at most and is revoked
when the job ends.

| permission | the app | release-please | Renovate |
| --- | --- | --- | --- |
| Contents | write | write: its branch, the tag, the release | write: its branches |
| Pull requests | write | write | write |
| Issues | write | write: the pull request's labels | write: the Dependency Dashboard, labels |
| Workflows | write | | write: the actions pinned in workflows |
| Commit statuses | write | | write: its "minimum release age" check |
| Checks | write; to be read | | read: whether CI passed |
| Metadata | read | read | read |

Renovate only reads checks (its GitHub platform module, 45.43.1), so the
app itself should have Checks as read-only: a leaked key then can't
forge a check that a rule may one day require.

**The image never meets the app.** Its jobs push and attest with the
workflow's own token, and the key isn't passed to `image.yml`. The app
has no permission on packages.

**The key is a secret of the environment `bot`,**
`BOT_APP_PRIVATE_KEY`, which only runs on `main` may use: a workflow
changed on a branch can't read it. It must not be a repository secret
too, which every branch can read. The app's ID isn't secret and is the
repository variable `BOT_APP_ID`. Two steps read the key, one in each
workflow, both actions pinned by commit. CI (`ci.yml`), which runs what a
pull request brings, names neither. The two jobs say `deployment: false`,
so that GitHub doesn't list each run as a deployment; the rule about
branches holds all the same (GitHub docs, "Control deployments").

```mermaid
flowchart LR
    K[["app's private key<br/>(environment bot, main only)"]]
    K --> A[release.yml:<br/>token step] -- "contents, pull requests,<br/>issues" --> RP[release-please]
    K --> B[renovate.yml:<br/>token step] -- "also workflows, statuses;<br/>checks to read" --> RN[Renovate]
    G[["workflow's GITHUB_TOKEN"]] -- "packages, attestations" --> I[image.yml]
    RP -. "only the tag's name" .-> I
```

**Renovate is pinned by version and digest,** because it is handed a
token that can write. It updates itself in the weekly GitHub Actions
pull request, after the same three days as everything else. It comes from
Docker Hub (`renovate/renovate`), with the same digest as on GHCR: GHCR
gives no release dates, and Renovate holds back for ever what has none
when a minimum age is asked for.

**`main` takes no push from the app.** A ruleset restricts updates,
deletions and force pushes and requires a linear history, and only the
repository's admin may bypass it. "Require a pull request" wouldn't do: the app can open one and merge
it.

**An image is only built from a commit of `main`, of the version its tag
says** (`scripts/release-commit.ts`, which `image.yml` runs from `main`'s
own copy). A tag can name any commit; without this, someone with the key
could tag their own, have the untouched workflow started for it on
`main`, and get an image that is honestly attested from there. Or tag an
old one as the newest release. The version is the one in release-please's
manifest and in `package.json`, at that commit.

### What differs from Mend's hosted app

`renovate.json` is the same. What Mend adds around it isn't there
(Renovate's docs, "Mend-hosted Apps Configuration", 45.43.1):

- **It runs once a day,** four times on Mondays, not all day long and at
  every event. A box ticked on the dashboard, or a rebase asked for,
  waits for the next run, or for one started by hand.
- **The dashboard is a new issue,** made by the app: Renovate only looks
  for its own issues and pull requests. Mend's stays until someone closes
  it, and what Mend's bot had been told to ignore, by closing its pull
  request, may be proposed again.
- **Nothing is kept between runs,** so each looks everything up again.
- **Fewer badges.** Mend adds `mergeConfidence:all-badges`;
  `config:recommended` keeps those for age and confidence.
- **The logs are the workflow's,** and public, not on Mend's portal.
- **The version is the one pinned,** not the one Mend chose that week.
- **No onboarding.** Without a `renovate.json` it does nothing.

**The two can't run side by side.** They use the same branch names, and
neither sees the other's pull requests, so each would push over the
other. Removing Mend's app is part of the move
([its steps, as of 0.3.0](https://github.com/carlosrberto/actual-budget-mcp/blob/v0.3.0/docs/releasing.md#moving-from-mends-renovate)).

Vulnerability alerts are off in this repository, and the app can't read
them. To have Renovate act on them, turn them on and give the app
"Dependabot alerts" as read-only, in `renovate.yml` too.

## What a leaked key reaches

**Take it as write access to this repository, and nothing else of its
owner's.** The key makes tokens with everything the app may do, until it
is deleted. Narrowing each job's token doesn't limit someone who has the
key itself.

**With `main` open, any token that can write contents reaches the
image,** release-please's narrowed one included. It needs no permission
on workflows or packages: push a changed `src/` to `main`, let
release-please open its pull request, merge it, and the untouched
`image.yml` builds, attests and tags the result. The ruleset is what
stops this; the environment alone wouldn't.

**With both settings, this is still within reach:**

- **The image's tags.** A workflow pushed to a branch gets the
  permissions it asks for, `packages: write` too, and the package trusts
  the repository, not a branch. So it can point `0.1.0` or `0.1` at an
  image of its own, or delete versions. It can't attest one from `main`.
  What protects who runs the image is therefore the attestation, checked
  **with `--source-ref refs/heads/main`**, or the digest of an image that
  passed that check. Without that flag an image from a branch passes; a
  tag alone proves nothing.
- **What a person merges.** It can change the bots' pull requests, or open
  one. The diff of a release pull request is worth reading: it should
  touch the version, the manifest and the changelog only.
- **Git tags and GitHub Releases,** which it can move, make and delete. An
  image can't come from a commit that was never on `main`, nor get
  another version's name. But several commits of `main` have the same
  version, from one release to the next: with the image deleted and its
  git tag moved among them, it could be built again from a later one. The
  ruleset on tags, below, closes that.
- **Any repository secret,** through a workflow on a branch. There should
  be none.

It can't reach another repository, the account, the repository's
settings, or anyone's deployment, budget or credentials, unless they then
run an image it made.

Renovate's own token, if stolen within its hour, can do the same for that
hour, and so can release-please's, but for changing a workflow. Neither
can read the key.

### The settings, on 2026-12-22

| setting | state |
| --- | --- |
| ruleset on `main`: restrict updates, deletions and force pushes, require a linear history; only the admin bypasses | on |
| environment `bot`, for `main` only | on |
| the key in it, and no longer a repository secret | on |
| the app's Checks as read-only | pending |
| "Allow GitHub Actions to create and approve pull requests" off: nothing needs it once release-please is the app | pending |
| a ruleset on tags `v*`: restrict updates and deletions, so that a release's tag can't move; release-please only makes new ones | suggested |

## Alternatives

- **`GITHUB_TOKEN` for both.** No key to keep. But the CI of every pull
  request waits for a person, and it can never change a workflow file, so
  Renovate couldn't update the actions.
- **A personal access token.** It acts as its owner, who then seems to
  have written every update, it is long-lived itself, and it stops when
  it expires.
- **Mend's hosted Renovate.** Nothing to run and no key here, against a
  third party's standing write access; and release-please would still
  need something.
- **An app for each.** Little gained: release-please's key alone could
  still write contents, which is what matters above. Two keys to keep and
  rotate, in the same place, for one maintainer.

## Consequences

- The release pull request's CI starts by itself.
- Only the admin can push to `main` or merge into it.
- There is a long-lived secret where there was none. Replacing it is in
  `docs/releasing.md`.
- GitHub turns off a public repository's scheduled workflows after 60
  days without activity in it; then updates stop until someone turns
  `renovate` on again.
