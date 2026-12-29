# 0043. The website is built from the docs with Hugo, and published by the release

Date: 2026-12-28
Status: accepted; the tool, the address and when it is published decided by
the user

## Context

The docs are about twenty pages read on GitHub: complete, but hard to
search, in no order, and with nothing before the details that shows what
the server is. A website can add that. It mustn't become a second copy of
the docs, a set of dependencies to keep up to date, or one more thing that
sees who reads about their money.

## Decision

**[Hugo](https://gohugo.io) and Tailwind's standalone program build it,**
from `website/`. Both are single programs, pinned by version and SHA-256 in
`.github/actions/website-tools`. The site adds nothing to `package.json` but
three commands. The start was the site of
[markraw](https://github.com/carlosrberto/markraw), by the same maintainer,
who reuses their own work here under this repo's license.

**The docs are the source, as they are.** Hugo mounts `docs/`, `README.md`
and `package.json`; nothing is copied, and no doc has front matter. One
file, `website/docs.toml`, says which docs are pages and in what order. A
page's description is its row in `docs/README.md`. Only the home page is
written for the site.

**A relative link works in both places.** On the site, one to a doc that is a
page goes to that page. Any other (a decision, a plan, a source file, a
contributor's page) goes to the file on GitHub:

- at the **release's tag,** when the site is built from one: the file is then
  the one that the docs were written with, also after `main` moves or
  deletes it, as it does with a finished plan;
- on **`main`,** when it is built from anything else. A branch with a fix goes
  away, and a link to it would break.

"Edit this page" always goes to `main`, since a tag can't be changed.

**A release publishes it, on GitHub Pages,** at
<https://actual-budget-mcp.carlosroberto.dev>. `release.yml` calls
`website.yml` once the image is tagged, as it does for the npm package, and it
can be started by hand. Never on a push to `main`: the site describes the
version people install. For the same reason a pre-release doesn't publish it,
nor a patch to an older minor (`scripts/website-release.ts`); by hand, anything
can be. The calling run is one of `main`, so the environment
`github-pages` allows `main` only.

**Everything comes from the site itself:** its fonts, its scripts, its search
(an index that Hugo makes, read by a small script) and Mermaid, which draws
the diagrams in the browser. There are no analytics and no cookies. Each page
has a `Content-Security-Policy` that makes the browser refuse anything else.
It is in the page, as GitHub Pages sets no headers of ours. Styles in the page
are allowed, since Mermaid writes them; scripts in the page aren't.

**A check runs on the built pages,** on every pull request and before
publishing (`scripts/website-check.ts`): links and anchors, on the site and
in the repo; a doc in no menu; a development address; anything loaded from
another host, or a page without that policy; and any warning of Hugo's.

## Alternatives

- **[VitePress](https://vitepress.dev):** more comes ready, search included,
  but with npm dependencies to update, in a repo whose lockfile is what
  people run with their Actual key.
- **The event of a published release** (`on: release`). It does fire here, as
  release-please acts with the app's token and not with GitHub's own. But it
  fires when the release is made, before its image exists, in a run apart
  from the release's; and the run is of the tag, so the environment would
  have to allow tags too.
- **Waiting for the npm package's approval.** Nothing tells the workflow that
  a person approved it. For the minutes between, the site names a version
  that npm doesn't have yet.
- **Drawing the diagrams when the site is built.** Mermaid needs a browser for
  it, which is a large tool to pin. The library is 2.7 MB, only on the pages
  with a diagram.
- **A search service, or a search program.** Twenty pages are one small file.

## Consequences

- A doc is changed in one place, and a pull request that breaks a link on the
  site fails.
- A new doc needs a line in `website/docs.toml` and a row in
  `docs/README.md`, or CI fails.
- A fix to the docs isn't on the site until the next release, or until
  someone publishes it by hand ([website/README.md](../../website/README.md#a-fix-between-releases)).
- The home page repeats facts of the docs in its own words. Nothing checks
  that they still agree. Only its demonstration is checked, against the tools
  themselves (`scripts/website-demo.test.ts`).
- The fonts, Mermaid and GitHub's mark are files in the repo, updated by hand.
- Revisit if the docs grow to need versions side by side, or images.
