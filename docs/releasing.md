# Releasing

A release is a pull request someone merges. Nothing is built, tagged or
pushed from a laptop. Why it works this way is
[decision 0013](decisions/0013-releases-and-the-image.md); the workflow
is `.github/workflows/release.yml`.

```mermaid
flowchart TD
    P[push to main] --> R{release-please:<br/>is it the release PR's merge?}
    R -- no --> U[opens or updates the release PR:<br/>version, CHANGELOG.md, package.json]
    U -. a person merges it .-> P
    R -- yes --> T[tag and GitHub Release]
    T --> B[build for amd64 and arm64,<br/>pushed by digest, without a tag]
    B --> S1[smoke test on amd64]
    B --> S2[smoke test on arm64]
    S1 --> A
    S2 --> A{repository public?}
    A -- yes --> V[attest, then verify]
    A -- no --> W[warn: not attested]
    V --> G[tag: exact and minor version]
    W --> G
    G --> C[prune old untagged images]
```

## Once, before the first release

- **Settings, Actions, General, Workflow permissions:** allow GitHub
  Actions to create and approve pull requests. Without it release-please
  can't open its PR.
- Decide whether the repository is public first: GitHub attests images
  of a private one only on Enterprise Cloud.

## Each release

1. The PR `chore(main): release x.y.z` is there as soon as `main` has a
   `feat`, a `fix` or a breaking change since the last one, and follows
   every push. Read its changelog. For another version, push a commit
   with the footer `Release-As: x.y.z`.
2. Start its CI from the PR ("Approve workflows to run"): GitHub holds
   the runs of a PR made by a workflow.
3. Merge it by squash or rebase (`main` is linear), with `main`'s own CI
   green: the release workflow tests the image, not the code again.
4. Watch the `release` run. If a job after `release-please` fails for a
   passing reason, "Re-run failed jobs". Otherwise fix it and release
   the next version; no tag names the failed image.

After the first one, check the package's visibility on GitHub, and once
the repository is public, check the image:

```sh
gh attestation verify oci://ghcr.io/carlosrberto/actual-budget-mcp:0.1.0 \
  --repo carlosrberto/actual-budget-mcp
```
