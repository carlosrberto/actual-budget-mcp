# Releasing

A release is a pull request someone merges. Nothing is built, tagged or
pushed from a laptop. Why it works this way is
[decision 0013](decisions/0013-releases-and-the-image.md) and, for the npm
package, [0032](decisions/0032-an-npm-package-staged-by-the-release.md); the
workflows are `.github/workflows/release.yml`, `image.yml` for the image
and `package.yml` for the package. `website.yml` publishes
[the website](../website/README.md#publishing), which describes the newest
full release
([0043](decisions/0043-the-website-is-built-from-the-docs-with-hugo.md)).

```mermaid
flowchart TD
    P[push to main] --> R{release-please:<br/>is it the release PR's merge?}
    R -- no --> U[opens or updates the release PR:<br/>version, CHANGELOG.md, package.json]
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
    PT --> ST[stage it on npm, with provenance]
    ST -. "a maintainer approves it<br/>on npmjs.com, with 2FA" .-> L([on npm])
```

## Once, before the first release

- **The app** that release-please and Renovate act as (below), with its
  ID and key. Without them the `release` run fails at its first step.
- The repository must be public: GitHub attests images of a private one
  only on Enterprise Cloud, and an image that isn't attested isn't tagged.
- **The npm account and its environment:** [below](#the-npm-package-once).
  Without them the last job, `stage on npm`, fails, after the image is
  published.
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
2. **For a new minor version, first change it in the docs that name it,** and
   push that to `main`: `rg -l 'actual-budget-mcp[:@]0\.' docs` lists them, and
   the table in `docs/install.md` has it too. The release publishes the website
   with the docs as they are at its tag. Then wait for the PR's CI, which starts
   by itself, as for anyone's PR.
3. Merge it by squash or rebase (`main` is linear), with CI green:
   the release workflow tests the image and the package, not the code again. Its diff
   should touch the version, the manifest and the changelog, nothing else.
   Before any squash, read the title and the description: they
   [become the commit](committing.md#merging-by-squash).
4. Watch the `release` run. If a job after `release-please` fails for a
   passing reason, "Re-run failed jobs". Not "Re-run all jobs": then
   release-please finds nothing left to release, and the image and the
   package are skipped. If that happened, start the `image` workflow by
   hand (Actions, image, Run workflow, on `main`) with the release's tag,
   such as `v0.1.0`, and after it `package`, the same way. Anyone who can
   write to the repository can. Each refuses a tag that already has what
   it makes, or whose commit isn't on `main` or is of another version, and
   `package` one from before there was a package. A
   package started by hand needs
   [a way to sign in](#starting-the-package-by-hand). If the code is at
   fault, fix it and release the next version; no tag names the failed
   image, and what was staged can be rejected. The website's jobs are apart:
   if they fail, the release is still good, and the site stays as it was.
5. **Approve the npm package,** once the run has staged it. On npmjs.com,
   under Staged Packages, compare the version, the dist-tag and the SHASUM
   with the run's summary, then approve it with 2FA. Until then nobody can
   install it. Reject one that no run of `main` staged. If several wait,
   approve the oldest first: each takes its dist-tag when approved.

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
gh attestation verify oci://ghcr.io/carlosrberto/actual-budget-mcp:0.9.0 \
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
npm init -y && npm install @carlosrberto/actual-budget-mcp@0.9.0
npm audit signatures
```

Its page on npm says which commit and workflow made it: `release.yml` of
this repository, or `package.yml` when started by hand.

## The npm package, once

npm only takes a trusted publisher for a package that exists. So the first
version is staged with a token that can't publish, and the token goes
right after. In this order:

1. **The account.** On npmjs.com, one named `carlosrberto` (the package's
   scope), with 2FA on.
2. **The environment.** In the repository's Settings, Environments, make
   `npm`, and under "Deployment branches and tags" choose "Selected
   branches and tags" with `main` only. Do it before the first release
   that has the package: GitHub makes a missing environment by itself, with
   no rule.
3. **The token,** just before that release. On npmjs.com, Access Tokens,
   Generate New Token: "Bypass two-factor authentication" **not** ticked;
   under Packages and scopes, "Read and write (stage only)", for the scope
   `@carlosrberto` if it is offered, or else for all packages; no
   organization; an expiry of a few days.
4. **The secret.** Put it in the environment, never in the repository's
   secrets, which every branch can read. This asks for it without showing
   it: `gh secret set NPM_STAGE_TOKEN --env npm`
5. **The release:** merge its PR, and wait for the run to stage the package.
   npm then shows a public, empty `0.0.0-stage`. Approve the staged version.
6. **Delete the token,** on npmjs.com, and the secret:
   `gh secret delete NPM_STAGE_TOKEN --env npm`
7. **Disallow tokens.** In the package's settings, Publishing access: "Require
   two-factor authentication and disallow tokens".
8. **The trusted publisher,** just before the *next* release, as a new one
   expires unless it publishes within 2 days. In the package's settings,
   Trusted publisher, GitHub Actions:

   | field | value |
   | --- | --- |
   | Organization or user | `carlosrberto` |
   | Repository | `actual-budget-mcp` |
   | Workflow filename | `release.yml`, which starts the run, and not `package.yml` |
   | Environment name | `npm` |
   | Allowed actions | `npm stage publish` only |

   Merge that release's PR and approve the package within the 2 days. If it
   expired, delete it and add it again.

### Starting the package by hand

**Try "Re-run failed jobs" on the release's own run first:** it signs in as
`release.yml`, and needs nothing more. For the first version, the token is
enough for either.

Otherwise, npm knows a run by the workflow that started it, so one of
`package.yml` needs a trusted publisher with that filename, and the rest
the same. It expires in the same way: add it only when it is needed. npm's
website says a package may have up to 10; the `npm trust` page of npm
11.21.3 says one. If npm refuses a second, delete `release.yml`'s, add
`package.yml`'s and start the run; just before the next release, put
`release.yml`'s back.

### When it says `ENEEDAUTH`

"This command requires you to be logged in" means that npm didn't take the
run's identity, and that there was no token to use instead. Nothing was
staged. npm doesn't say more, but its log does: the step prints those
lines, which start with a number and `verbose oidc`, below its error. Look
at the trusted publisher in the package's settings:

- **there is none:** for the first version, the secret `NPM_STAGE_TOKEN`
  isn't in the environment `npm`; for a later one, step 8 wasn't done;
- **it expired:** more than 2 days passed before its first version;
- **a field differs:** the workflow is the one that *started* the run
  (`release.yml`, or `package.yml` by hand), and the environment is `npm`.
  npm doesn't check them when you save.

Delete it, add it again, then "Re-run failed jobs".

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
| Environments, `npm`: deployment branches | `main` only; no secret, but for [the first version](#the-npm-package-once) |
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
