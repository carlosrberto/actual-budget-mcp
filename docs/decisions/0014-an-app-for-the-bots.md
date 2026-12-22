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
| Checks | write | | read: whether CI passed |
| Metadata | read | read | read |

Renovate 45 only reads checks (its GitHub platform module, 45.47.5), so
the app itself could have Checks as read-only.

**The image never meets the app.** Its jobs push and attest with the
workflow's own token, and the key isn't passed to `image.yml`. The app
has no permission on packages.

**The key is one repository secret,** `BOT_APP_PRIVATE_KEY`; the app's ID
isn't secret and is the variable `BOT_APP_ID`. Two steps read the key, one
in each workflow, both actions pinned by commit. Only runs on `main` get
that far, and GitHub gives no secret to a fork's pull request. CI
(`ci.yml`), which runs what a pull request brings, names no secret.

```mermaid
flowchart LR
    K[["app's private key<br/>(repository secret)"]]
    K --> A[release.yml:<br/>token step] -- "contents, pull requests,<br/>issues" --> RP[release-please]
    K --> B[renovate.yml:<br/>token step] -- "also workflows, statuses;<br/>checks to read" --> RN[Renovate]
    G[["workflow's GITHUB_TOKEN"]] -- "packages, attestations" --> I[image.yml]
    RP -. "only the tag's name" .-> I
```

**Renovate is pinned by version and digest,** because it is handed a
token that can write. It updates itself in the weekly GitHub Actions
pull request. GHCR gives no release dates, and Renovate holds back what
has none when a minimum age is asked for, so `renovate.json` lifts that
for this one image: without it, Renovate would never move itself.

### What differs from Mend's hosted app

`renovate.json` is the same but for that rule. What Mend adds around it
isn't there (Renovate's docs, "Mend-hosted Apps Configuration", 45.47.5):

- **It runs once a day,** four times on Mondays, not all day long and at
  every event. A box ticked on the dashboard, or a rebase asked for,
  waits for the next run, or for one started by hand.
- **The dashboard is a new issue,** made by the app: Renovate only looks
  for its own. Mend's stays until someone closes it.
- **Fewer badges.** Mend adds `mergeConfidence:all-badges`;
  `config:recommended` keeps those for age and confidence.
- **The logs are the workflow's,** and public, not on Mend's portal.
- **The version is the one pinned,** not the one Mend chose that week.
- **No onboarding.** Without a `renovate.json` it does nothing.

Vulnerability alerts are off in this repository, and the app can't read
them. To have Renovate act on them, turn them on and give the app
"Dependabot alerts" as read-only, in `renovate.yml` too.

## What a leaked key reaches

**Take it as write access to this repository, and nothing else of its
owner's.** The key makes tokens with everything the app may do, until it
is revoked. Narrowing each job's token doesn't limit someone who has the
key itself.

- It can push to `main`, which has no protection today, and change
  workflows. A workflow it changes runs with the permissions it writes
  there, so **it reaches the image too**: it can publish and attest one
  from `main`, and that passes the check the README gives. "No
  permission on packages" stops an accident, not a thief.
- It can read the repository's other secrets the same way. There are
  none today.
- It can't reach another repository, the account, the repository's
  settings, or anyone's deployment, budget or credentials, unless they
  then run an image it made.

Renovate's own token, if stolen within its hour, has contents and
workflows too: with them it can push a workflow that reads the key. That
is why its image is pinned.

Two settings would narrow this, and are the owner's to choose: the key
in an environment limited to `main`, so that a workflow on another branch
can't read it, and a ruleset on `main` that the app can't bypass. The
first is worth little without the second.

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
- **An app for each.** A leak of release-please's key wouldn't reach the
  workflows. Two keys to keep and rotate, in the same place, for one
  maintainer.

## Consequences

- The release pull request's CI starts by itself.
- "Allow GitHub Actions to create and approve pull requests" isn't
  needed any more, and can be turned off.
- There is a long-lived secret where there was none. Replacing it is in
  `docs/releasing.md`.
- GitHub turns off a public repository's scheduled workflows after 60
  days without activity in it; then updates stop until someone turns
  `renovate` on again.
