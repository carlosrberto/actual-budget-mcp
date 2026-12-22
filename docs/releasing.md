# Releasing

A release is a pull request someone merges. Nothing is built, tagged or
pushed from a laptop. Why it works this way is
[decision 0013](decisions/0013-releases-and-the-image.md); the workflows
are `.github/workflows/release.yml` and, for the image, `image.yml`.

```mermaid
flowchart TD
    P[push to main] --> R{release-please:<br/>is it the release PR's merge?}
    R -- no --> U[opens or updates the release PR:<br/>version, CHANGELOG.md, package.json]
    U -. a person merges it .-> P
    R -- yes --> T[tag and GitHub Release]
    T --> K{is it a commit of main, of that version,<br/>with no image yet?}
    K -- no --> X([stop])
    K -- yes --> B[build for amd64 and arm64,<br/>pushed by digest, without a tag]
    B --> S1[smoke test on amd64]
    B --> S2[smoke test on arm64]
    H([started by hand for a tag]) --> K
    S1 --> V[attest, then verify]
    S2 --> V
    V --> G[tag the image: its exact version, and its minor one<br/>if it is the newest of that minor and no pre-release]
    G --> C[prune old untagged images]
```

## Once, before the first release

- **The app** that release-please and Renovate act as (below), with its
  ID and key. Without them the `release` run fails at its first step.
- The repository must be public: GitHub attests images of a private one
  only on Enterprise Cloud, and an image that isn't attested isn't tagged.

## Each release

1. The PR `chore(main): release x.y.z` is there as soon as `main` has a
   `feat`, a `fix` or a breaking change since the last one, and follows
   every push. Read its changelog. For another version, push a commit
   with the footer `Release-As: x.y.z`. A pre-release (`x.y.z-rc.1`)
   works too; it never moves the image's minor tag.
2. Its CI starts by itself, as for anyone's PR. Wait for it.
3. Merge it by squash or rebase (`main` is linear), with CI green:
   the release workflow tests the image, not the code again. Its diff
   should touch the version, the manifest and the changelog, nothing else.
4. Watch the `release` run. If a job after `release-please` fails for a
   passing reason, "Re-run failed jobs". Not "Re-run all jobs": then
   release-please finds nothing left to release, and the image is
   skipped. If that happened, start the `image` workflow by hand (Actions,
   image, Run workflow, on `main`) with the release's tag, such as
   `v0.1.0`. Anyone who can write to the repository can. It refuses a
   tag that already has its image, or whose commit isn't on `main` or
   is of another version. If the code is at fault, fix it and release the next version; no tag
   names the failed image.

After the first one:

- **The package's visibility:** make it public in its settings if it
  isn't.
- **Its access:** under Package settings, Manage Actions access, this
  repository should have the Admin role. A package its workflow made gets
  it by itself, says GitHub; without it `prune` can't delete, and fails
  after everything is published.
- **The image:**

```sh
gh attestation verify oci://ghcr.io/carlosrberto/actual-budget-mcp:0.1.0 \
  --repo carlosrberto/actual-budget-mcp \
  --signer-workflow carlosrberto/actual-budget-mcp/.github/workflows/image.yml \
  --source-ref refs/heads/main
```

The last line is needed: without it, an image made by a workflow on any
branch passes too. A tag can be moved by whoever can write here, so what
to run is best named by the digest that passed.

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

### Moving from Mend's Renovate

Once, when `renovate.yml` first reaches `main`:

1. **Before the push,** uninstall Mend's Renovate app from the repository
   (your account's Settings, Applications, Installed GitHub Apps). Two
   Renovates use the same branches and push over each other, and ours
   starts by itself at the next 01:17 UTC.
2. Before the push too, put the app's key in the environment `bot`, and
   delete the repository secret of the same name.
3. Close Mend's Dependency Dashboard (#14). The app opens its own.
4. After the push, start `renovate` by hand with the dry run `full`, and
   then without one.
