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
    T --> K{does the tag have<br/>an image already?}
    K -- yes --> X([stop])
    K -- no --> B[build for amd64 and arm64,<br/>pushed by digest, without a tag]
    B --> S1[smoke test on amd64]
    B --> S2[smoke test on arm64]
    H([started by hand for a tag]) --> K
    S1 --> V[attest, then verify]
    S2 --> V
    V --> G[tag the image: its exact version, and its minor one<br/>if it is the newest of that minor and no pre-release]
    G --> C[prune old untagged images]
```

## Once, before the first release

- **Settings, Actions, General, Workflow permissions:** allow GitHub
  Actions to create and approve pull requests. Without it release-please
  can't open its PR.
- The repository must be public: GitHub attests images of a private one
  only on Enterprise Cloud, and an image that isn't attested isn't tagged.

## Each release

1. The PR `chore(main): release x.y.z` is there as soon as `main` has a
   `feat`, a `fix` or a breaking change since the last one, and follows
   every push. Read its changelog. For another version, push a commit
   with the footer `Release-As: x.y.z`. A pre-release (`x.y.z-rc.1`)
   works too; it never moves the image's minor tag.
2. Start its CI from the PR ("Approve workflows to run"): GitHub holds
   the runs of a PR made by a workflow.
3. Merge it by squash or rebase (`main` is linear), with `main`'s own CI
   green: the release workflow tests the image, not the code again.
4. Watch the `release` run. If a job after `release-please` fails for a
   passing reason, "Re-run failed jobs". Not "Re-run all jobs": then
   release-please finds nothing left to release, and the image is
   skipped. If that happened, start the `image` workflow by hand (Actions,
   image, Run workflow, on `main`) with the release's tag, such as
   `v0.1.0`. Anyone who can write to the repository can. It refuses a
   tag that already has its image. If the code is at fault, fix it and release the next
   version; no tag names the failed image.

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
