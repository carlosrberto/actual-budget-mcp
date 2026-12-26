# 0013. Releases come from a merged pull request, and the image from the release

Date: 2026-12-21
Status: accepted
The image's test on each architecture superseded by
[0034](0034-every-check-runs-on-one-linux-machine.md): on amd64 only.

## Context

The server's main form is a container image that several people's
budgets go through, so who runs it needs to know which code is in it,
and that nobody's laptop made it. Releasing should also be small: one
person maintains this, and Actual itself releases every month.

What limits the choices, read on 2026-12-21:

- A tag, or a release, made with a workflow's own `GITHUB_TOKEN` starts
  no other workflow (GitHub docs, "Triggering a workflow";
  release-please-action v5.0.4, README). A workflow "on tags" would
  silently never run.
- A pull request made with that token gets its CI runs waiting for
  someone's approval (same page).
- GitHub signs attestations for public repositories on every plan, and
  for private ones only on Enterprise Cloud (`actions/attest` v4.2.2,
  README).
- With stderr on a terminal, a server over HTTP can stop at a log line
  and ignore SIGTERM ([0012](0012-stateless-http-on-node-http.md)).

## Decision

**Releases: release-please.** It reads the Conventional Commits already
required here and keeps one pull request open with the next version, the
changelog and `package.json`'s version. A person merges it; that makes
the tag (`v0.1.0`) and the GitHub Release. Before 1.0 a breaking change
is a minor version; a `Release-As: x.y.z` footer picks any other. It
uses the workflow's own token, so there is no other credential to keep;
its pull request's CI is started by hand. (Since
[0014](0014-an-app-for-the-bots.md): it acts as this repository's own
app, and that CI starts by itself.)

**What ships is a `fix`.** release-please asks for a release only for
`feat`, `fix`, a breaking change and the like, not for a `chore`. So
Renovate commits an update of a production dependency or of the base
image as `fix(deps)`: people running the image need it. An update of a
development tool stays `chore(deps)`.

**The image is built in the same run,** after the release step and only
when it made one, for amd64 and arm64, by a workflow that can also be
started by hand for a tag whose image is missing (`image.yml`). It is pushed to GitHub's
registry (GHCR) **by digest, and named last**: tested on a machine of
each architecture, attested, the attestation verified, then tagged. A
tag never names an image that failed on the way.

**Tags are the exact version and the minor one** (`0.1.0`, `0.1`), and
no `latest`: before 1.0 a minor version may break, so nobody should be
moved to one by a restart. The minor tag names the newest release of its
minor: a pre-release (`0.2.0-rc.1`) gets its exact tag only, and so does
an older release whose job ends late or is run again. Which tags an image
gets is a tested function (`scripts/image-tags.ts`), and one job at a
time gives them. An exact tag is never given twice: the image's workflow
stops before building when it already names one, as a second build would
have another digest, and the first, which people pinned, would lose its
tag and be pruned. GitHub itself would let a tag be moved; a digest can't
be.

**No image is tagged unsigned.** The attestation needs the repository to
be public, which it is; were it private again, a release would stop
there.

**Untagged images older than 30 days are pruned** after a release.
Images of one release are one index and an image per architecture, which
are themselves untagged: the action used
(`dataaxiom/ghcr-cleanup-action`) follows the index and keeps them.

**The image:**

- `node:26.15.1-slim`, pinned by digest. The exact version and not
  `26-slim`, so a Renovate pull request says which Node it brings. It
  must be the Node that `package.json` pins for Volta, which CI installs
  too, or the suite would run on one and the image on another: a unit
  test fails when they differ. Renovate moves both in one pull request, without the wait it
  gives other updates: Docker Hub pushes a tag again at each rebuild,
  which starts that wait over for the image alone.
- **Without npm, and with no setuid or setgid program.** The server uses
  neither, and `no-new-privileges` protects only who sets it. A command
  can't run in another architecture's image without emulation, so the
  base's files are changed on the builder's own platform and copied whole
  into an empty image.
- HTTP only. stdio is a process the client starts; the README installs
  it from the source.
- `/config` (principals and secrets) is only read; `/data` (tokens) is
  written by the `token` command; `/tmp` has the budget copies. They are
  apart so the first can be mounted read-only and the last in memory.
  None is a `VOLUME`: Docker would make one without being asked, and
  leave tokens or a killed read's budget in a volume nobody named.
- It runs as user 1000, or as any other: the code is root's and
  readable by all, and nothing else is written. Whoever mounts folders
  runs it as their owner, so the secrets stay `chmod 600`.
- **Its health check asks `GET /health`,** which answers 200 and nothing
  more, to anyone. It doesn't look at the tokens file or at Actual: a
  restart mends neither, and an outage of one person's Actual must not
  restart everyone's server. It is checked after `Host`, like any
  request, and never logged.
- **It gets no terminal.** Nothing in the image can prevent `-t`; the
  README says not to.

## Alternatives

- **Releasing by pushing a tag by hand.** Two steps fewer to build, but
  the version and the notes come from a laptop, and `package.json` can
  disagree with the tag.
- **A separate workflow on the release.** It never starts, unless
  release-please is given a personal token: a long-lived credential that
  can write to the repository.
- **Tagging at push, then testing.** Simpler by a job, but a broken
  image has the name people pull until the next one.
- **A `latest` tag.** Convenient for a first try, and an unplanned
  upgrade for everyone else.
- **`/health` answered by the 404 any other path gets.** It needs no
  code, but any server on that port would pass, and a proxy's health
  check wants a 200.
- **A smaller base (Alpine, distroless).** Alpine's libc isn't the one
  the tests run on; distroless has no line for Node 26 that Renovate
  could follow beside the other pins. The size is mostly Actual's
  library and what it depends on.
- **Emulation (QEMU) to change the base in place.** One more action, and
  a privileged image run in the job that can push.
- **Our own pruning script.** One action fewer with a token that can
  delete packages, against code of ours that can't be tested without a
  registry like GitHub's. The action is pinned by commit, and its job
  holds that permission alone.

## Consequences

- The release needs one setting: Actions may create pull requests. (Since
  [0014](0014-an-app-for-the-bots.md): the app and its key instead;
  `docs/releasing.md`.)
- If a job after the release fails, the GitHub Release is there without
  its image. Running the failed jobs again finishes it, or starting the
  `image` workflow for its tag; if the code is at fault, the next version
  does.
- The image is built from the released tag, which must be a commit of
  `main` of that version ([0014](0014-an-app-for-the-bots.md)), but the attestation names the
  commit its workflow ran on: a later one when the image is made by hand,
  or when another push to `main` came right after the merge.
- Whoever can write to the repository can run a changed copy of the
  image's workflow from a branch, and sign with it. The check we document
  therefore asks for that workflow, on `main`, and not only for the
  repository. With more maintainers, an environment limited to `main`
  would stop it at the source.
- The base's layers are copied, not shared: the image doesn't share them
  with others on `node`, and the variables the base sets are gone (`PATH`
  is set again).
- Whoever wants reproducible deployments pins the digest.
- Revisit at 1.0 (a major tag).
