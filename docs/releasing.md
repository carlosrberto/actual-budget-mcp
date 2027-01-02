# Releasing

A release is a pull request someone merges. Nothing is built, tagged or
pushed from a laptop. Why it works this way is
[decision 0013](decisions/0013-releases-and-the-image.md) and, for the npm
package, [0032](decisions/0032-an-npm-package-staged-by-the-release.md) and
[0048](decisions/0048-the-release-publishes-the-npm-package.md), and for
Homebrew [0049](decisions/0049-homebrew-installs-an-archive-from-the-release.md);
the workflows are `.github/workflows/release.yml`, `image.yml` for the image
`package.yml` for the package, and `homebrew.yml` for
[Homebrew](#homebrew). `website.yml` publishes
[the website](../website/README.md#publishing), which describes the newest
full release
([0043](decisions/0043-the-website-is-built-from-the-docs-with-hugo.md)).

```mermaid
flowchart TD
    P[push to main] --> R{release-please:<br/>is it the release PR's merge?}
    R -- no --> U[opens or updates the release PR:<br/>version, CHANGELOG.md, package.json,<br/>and the version in the docs]
    U -. a person merges it .-> P
    R -- yes --> T[tag and GitHub Release]
    T --> K{is it a commit of main, of that version,<br/>with no image yet?}
    K -- no --> X([stop])
    K -- yes --> B[build for amd64 and arm64,<br/>pushed by digest, without a tag]
    B --> S[smoke test on amd64]
    H([started by hand for a tag]) --> K
    S --> V[attest, then verify]
    V --> G[tag the image: its exact version, and its minor one<br/>if it is the newest of that minor and no pre-release]
    G --> C[prune old untagged images]
    C --> W[build the website from the tag, check it]
    W --> WN{is it the newest release,<br/>and no pre-release?}
    WN -- no --> XW([the site stays as it is])
    WN -- yes --> WP[publish the website]
    HW([started by hand for a tag, main or a branch]) --> WH[build the website from it,<br/>check it]
    WH --> WP
    C --> N{is the version<br/>not on npm yet?}
    HP([started by hand for a tag]) --> N
    N -- no --> XP([stop])
    N -- yes --> PK[pack the npm package, once]
    PK --> PT[smoke test of that file<br/>on Linux amd64]
    PT --> L[publish that file on npm, with provenance]
    C --> A{does the release<br/>have the archive?}
    HA([started by hand for a tag]) --> A
    A -- no --> AB[build the archive, once]
    AB --> AT[smoke test of that file<br/>on Linux amd64]
    AT --> AA[attach that file to the release]
    AA --> AN{is it the newest release,<br/>and no pre-release?}
    A -- yes --> AN
    AN -- no --> XA([Homebrew stays as it is])
    AN -- yes --> AS[start Bump in the tap,<br/>which commits the formula]
```

## Once, before the first release

- **The app** that release-please and Renovate act as (below), with its
  ID and key. Without them the `release` run fails at its first step.
- The repository must be public: GitHub attests images of a private one
  only on Enterprise Cloud, and an image that isn't attested isn't tagged.
- **The npm account and its environment:** [below](#the-npm-package-once).
  Without them the last job, `publish on npm`, fails, after the image is
  published.
- **The key of the tap's app and its environment:** [below](#homebrew). Without
  them the job `start the tap's Bump` fails, and nothing else does.
- **GitHub Pages, its environment and the domain:**
  [the website's settings](../website/README.md#the-settings-once). Without
  them the job `publish` of the website fails, and nothing else does.

## Each release

1. The PR `chore(main): release x.y.z` is there as soon as `main` has a
   `feat`, a `fix` or a breaking change since the last one, and follows
   every push. Read its changelog. For another version, push a commit
   with the footer `Release-As: x.y.z`. A pre-release (`x.y.z-rc.1`)
   works too; it never moves the image's minor tag, nor changes the
   website.
2. Wait for the PR's CI, which starts by itself, as for anyone's PR. A second
   job of the `release` run has the docs in the PR name the new version
   ([0056](decisions/0056-the-release-pr-names-its-version-in-the-docs.md)). If
   that job failed, CI does too: re-run the job. CI starts twice, and the first
   run is canceled or fails: wait for the second. In a page, name a version only
   as `actual-budget-mcp:` or `actual-budget-mcp@` and the number, which is how
   the job finds it, and never an older one that way. A pre-release leaves the
   docs as they are.
3. Merge it by squash or rebase (`main` is linear), with CI green. **This is
   the last step a person takes:** the image and the npm package are then
   published by themselves, and npm never takes the same version twice.
   The release workflow tests the image and the package, not the code again.
   The PR's diff should touch the version, the manifest, the changelog and the
   version in the docs, nothing else.
   Before any squash, read the title and the description: they
   [become the commit](committing.md#merging-by-squash).
4. Watch the `release` run. If a job after `release-please` fails for a
   passing reason, "Re-run failed jobs". Not "Re-run all jobs": then
   release-please finds nothing left to release, and the image and the
   package are skipped. If that happened, start the `image` workflow by
   hand (Actions, image, Run workflow, on `main`) with the release's tag,
   such as `v0.1.0`, and after it `package` and `homebrew`, the same way. Anyone who can
   write to the repository can. Each refuses a tag that already has what
   it makes, or whose commit isn't on `main` or is of another version, and
   `package` one from before there was a package. A
   package started by hand needs
   [a way to sign in](#starting-the-package-by-hand). If the code is at
   fault, fix it and release the next version; no tag names the failed
   image. The website's jobs are apart:
   if they fail, the release is still good, and the site stays as it was.
5. **Look at the run's summary.** It names the version on npm and its
   dist-tag: `latest`, `next` for a pre-release, or `older` when a newer
   release is there. When npm hasn't confirmed the dist-tag, the summary says
   which one was asked for: check it on the package's page. If the job `publish on npm` failed, see
   [below](#when-publishing-on-npm-fails).

A version on npm can't be replaced. If one is bad, release the next, and mark
the bad one: `npm deprecate @carlosrberto/actual-budget-mcp@x.y.z "why"`, from
an account that is signed in, with 2FA.

After the first one:

- **The visibility of the image's package:** make it public in its settings if it
  isn't.
- **Its access:** under Package settings, Manage Actions access, this
  repository should have the Admin role. A package its workflow made gets
  it by itself, says GitHub; without it `prune` can't delete, and fails
  after the image is published. The npm package then waits: it needs the
  whole image workflow to pass.
- **The image:**

```sh
gh attestation verify oci://ghcr.io/carlosrberto/actual-budget-mcp:0.12.0 \
  --repo carlosrberto/actual-budget-mcp \
  --signer-workflow carlosrberto/actual-budget-mcp/.github/workflows/image.yml \
  --source-ref refs/heads/main
```

The last line is needed: without it, an image made by a workflow on any
branch passes too. A tag can be moved by whoever can write here, so what
to run is best named by the digest that passed.

- **The npm package,** in an empty folder. It checks npm's signature and
  the provenance of everything installed:

```sh
npm init -y && npm install @carlosrberto/actual-budget-mcp@0.12.0
npm audit signatures
```

Its page on npm says which commit and workflow made it: `release.yml` of
this repository, or `package.yml` when started by hand.

## The npm package, once

No token of npm is kept anywhere: npm takes the package from this repository's
release workflow alone. The package exists; a new one would need its first
version published another way, as npm takes a trusted publisher only for a
package that is there. It needs:

1. **The account.** On npmjs.com, one named `carlosrberto` (the package's
   scope), with 2FA on.
2. **The environment.** In the repository's Settings, Environments: `npm`,
   and under "Deployment branches and tags", "Selected branches and tags" with
   `main` only. GitHub makes a missing environment by itself, with no rule.
3. **No tokens.** In the package's settings on npmjs.com, Publishing access:
   "Require two-factor authentication and disallow tokens". It doesn't stop a
   trusted publisher, which has no token.
4. **The trusted publisher.** In the package's settings, Trusted publisher,
   GitHub Actions:

   | field | value |
   | --- | --- |
   | Organization or user | `carlosrberto` |
   | Repository | `actual-budget-mcp` |
   | Workflow filename | `release.yml`, which starts the run, and not `package.yml` |
   | Environment name | `npm` |
   | Allowed actions | `npm publish`. `npm stage publish` is always allowed; `npm dist-tag` isn't needed |

   **Add it just before a release:** a new one expires unless it publishes
   within 2 days. npm's docs say that one can't be changed once made. If the
   page doesn't let you change what you need to, delete it and add it again,
   and merge a release's PR within the 2 days.

### Starting the package by hand

**Try "Re-run failed jobs" on the release's own run first:** it signs in as
`release.yml`, and needs nothing more. GitHub allows it for 30 days.

Otherwise, npm knows a run by the workflow that started it, so one of
`package.yml` needs a trusted publisher with that filename, and the rest
the same. It expires in the same way: add it only when it is needed, and
delete it after. npm's website says a package may have up to 10; the `npm
trust` page of npm 11.21.3 says one. If npm refuses a second, delete
`release.yml`'s, add `package.yml`'s and start the run; just before the next
release, put `release.yml`'s back.

### When publishing on npm fails

The job fails if npm ended with an error and, asked for over a minute, doesn't
show the version, or if npm has another file under it. **"Re-run failed jobs" is always safe:** it sends the
same tested file, and if npm has it by then, the job says so and passes. If
npm accepted the file and is only slow to show it, the job passes, and its
summary says that. Don't use "Re-run all jobs", which
[skips the package](#each-release).

npm's own error is in the job's log:

- **a 5xx, or no answer in time:** wait, then "Re-run failed jobs".
- **`ENEEDAUTH`,** "This command requires you to be logged in": npm didn't
  take the run's identity. npm doesn't say more, but its log does: the job
  prints those lines, which have `verbose oidc`, below its error. Look at the
  trusted publisher in the package's settings:
  - **there is none,** or **it expired:** more than 2 days passed before its
    first version;
  - **a field differs:** the workflow is the one that *started* the run
    (`release.yml`, or `package.yml` by hand), and the environment is `npm`.
    npm doesn't check them when you save;
  - **it doesn't allow `npm publish`,** under Allowed actions. npm's docs don't
    say which error that gives, so look at this whatever the refusal.

  Delete it, add it again, then "Re-run failed jobs".
- **another refusal:** npm may have taken the identity, and not what it asked
  to do. Look at the same settings, Allowed actions first.
- **"npm has another file under" the version:** the number is taken by
  something this run didn't make, and running it again can't help. Find out what published it, from its page on
  npm, and release the next version.

## Homebrew

`homebrew.yml` builds the archive, attaches it to the GitHub release as
`actual-budget-mcp-x.y.z.tar.gz`, and starts the Bump workflow of
[the tap](https://github.com/carlosrberto/homebrew-tap). Bump runs
`scripts/formula.sh` at the release's tag and commits what it prints. The job
here only starts it: look at the tap's Actions to see how it ended.

A pre-release, or a patch to an older minor, gets its archive and stops there.

### Its key, once

The tap has a GitHub App of its own, which can only run the tap's workflows.
**The tap must know this app first:** its Bump has a list.

1. **The environment.** In the repository's Settings, Environments: `homebrew`,
   and under "Deployment branches and tags", "Selected branches and tags" with
   `main` only. GitHub makes a missing environment by itself, with no rule.
2. **The key,** from its file, so that it is never on screen or in the shell's
   history: `gh secret set TAP_APP_PRIVATE_KEY --env homebrew < the-file.pem`.
   Not with the tap's `set-app-secrets.sh`, which makes a repository secret, one
   that any branch's workflow can read.
3. **The app's ID,** a number on its settings page:
   `gh variable set TAP_APP_ID --body <the ID>`.

To replace the key, make a new one in that app's settings, set it here and in the
tap's other apps, and delete the old one. If it leaked, delete it first: what it
reaches is in
[decision 0049](decisions/0049-homebrew-installs-an-archive-from-the-release.md#what-a-leaked-key-reaches).

### When Homebrew fails

The image, the npm package and the website don't wait for it. **"Re-run failed
jobs" is safe,** and so is starting `homebrew` by hand with the release's tag: an
archive that is attached stays, and Bump commits nothing when nothing changed.

- **`attach to the release` says that the release doesn't have this file:** if
  GitHub says "no such file", run it again. If it has another file, or an upload
  that was cut short, look at the release's page. Delete the file only if no
  formula has it yet, then run the job again. Otherwise release the next version.
- **`start the tap's Bump` fails to get a token:** the environment has no key, or
  `TAP_APP_ID` is wrong, or the app isn't on the tap any more.
- **it fails to start Bump:** the app isn't in the list of the tap's `bump.yml`,
  or Bump is turned off.
- **Bump fails, or people can't install it:** the tap's `AGENTS.md` says what to
  do for each. It uses the script at the tag, so a mistake in the formula takes a
  new release.

### When Homebrew's `node` moves to 27

About April 2027. Upgrading `node` then takes Node 26 from those who have the
server, and it stops starting. **Release a version that day,** with any `fix`:
`brew upgrade` then brings Node 26 back with it. Check first that `brew info
node@26` shows a formula of its own. Until they upgrade, the server says to run
`brew reinstall actual-budget-mcp`.

## The app, and its key

release-please and Renovate act as `actual-budget-mcp-bot`, a GitHub App
installed on this repository only. What it may do and why, and what a
leaked key reaches, is in
[decision 0014](decisions/0014-an-app-for-the-bots.md).

| where, in the repository's Settings | what |
| --- | --- |
| Secrets and variables, Actions: variable `BOT_APP_ID` | the app's ID; not secret |
| Environments, `bot`: secret `BOT_APP_PRIVATE_KEY` | its private key, the whole `.pem` file; never a repository secret, which any branch's workflow can read |
| Environments, `bot`: deployment branches | `main` only |
| Environments, `github-pages`: deployment branches | `main` only; no secret |
| Environments, `npm`: deployment branches | `main` only; no secret |
| Secrets and variables, Actions: variable `TAP_APP_ID` | the ID of [the tap's app](#homebrew); not secret |
| Environments, `homebrew`: secret `TAP_APP_PRIVATE_KEY` | that app's private key, the whole `.pem` file; never a repository secret |
| Environments, `homebrew`: deployment branches | `main` only |
| Rules, Rulesets, `main` | restrict updates, deletions and force pushes, require a linear history; only the admin bypasses |

**To replace the key,** once in a while or when in doubt:

1. In the app's settings (your account's Settings, Developer settings,
   GitHub Apps), under Private keys, generate a new one. A `.pem` file is
   downloaded.
2. Put it in the secret from the file, so that it is never on screen or
   in the shell's history:
   `gh secret set BOT_APP_PRIVATE_KEY --env bot < the-file.pem`
3. Start the `renovate` workflow by hand with the dry run `lookup`. If it
   passes, the new key works.
4. Delete the old key in the app's settings, and the file.

**If the key leaked,** in this order:

1. **Suspend the app's installation** (your account's Settings,
   Applications, Installed GitHub Apps, Configure). That stops the key
   and every token made with it at once. The bots stop; nothing else does.
2. **Generate a new key** in the app's settings, and put it nowhere yet.
   GitHub doesn't delete an app's only key.
3. **Delete the leaked key.**
4. **Look at what the app did:** commits on every branch, tags, pull
   requests, workflow runs, releases, and the image's versions and tags.
   Check the attestation of each image people may have pulled, as above.
5. **Put the new key in the environment's secret,** as when replacing it,
   and only then unsuspend the installation.

## Dependency updates

The `renovate` workflow runs every day, and on Mondays a few times, when
the weekly groups are due. What it may update is in `renovate.json`; a
person merges each PR. Its Dependency Dashboard is an issue: tick a box
there, then wait for the next run or start the workflow by hand.
