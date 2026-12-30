# The website

<https://actual-budget-mcp.carlosroberto.dev>, built by
[Hugo](https://gohugo.io) and [Tailwind CSS](https://tailwindcss.com) from
the Markdown of this repo. Why it is so is
[decision 0043](../docs/decisions/0043-the-website-is-built-from-the-docs-with-hugo.md).

## See it

You need Node, and two programs in your `PATH`, at the versions in
[the CI's action](../.github/actions/website-tools/action.yml):

- **`hugo`:** `brew install hugo`, or
  [a release](https://github.com/gohugoio/hugo/releases);
- **`tailwindcss`:** the standalone program, from
  [a release](https://github.com/tailwindlabs/tailwindcss/releases), and not
  the npm package.

```
pnpm website:serve   at http://localhost:1313, or PORT; follows your changes
pnpm website:build   into website/public, as it is published, and checked
pnpm website:check   the same, into a folder removed afterwards; CI runs it
```

## The docs' pages

They are the files of `docs/`, which stay plain Markdown that reads well on
GitHub. To change a page, change its file.

**To add one:** a line in [docs.toml](docs.toml), where the menu's order is,
and a row in [docs/README.md](../docs/README.md), which is its description.
A page for whoever works on the server goes in `on_github` instead.

- **Its address** follows its file: `docs/auth/tokens.md` is at
  `/docs/auth/tokens/`. GitHub Pages has no redirects, so a file that moves
  breaks the links others have to it.
- **Links** are relative, as GitHub wants them. One to a page of the site goes
  there, and any other to GitHub: at the release's tag, or on `main` if the
  site isn't built from a release. Anchors are the ones GitHub makes.
- **A code block with a language** has a Copy button. One without is shown as
  what someone sees, such as a command's output. For an address or a text to
  copy, the language is `text`.
- **Homebrew and npm** are tabs where a doc has the two one after the other: the
  name in bold, alone on its line, then its code block (`assets/js/tabs.js`). A
  choice is for the whole site, and is kept in the browser. GitHub shows both.
- **Boxes** are GitHub's five (`> [!NOTE]`), with no title of their own.
- **Mermaid diagrams** are drawn in the browser. The check doesn't draw them:
  look at a new one, in both themes. A flowchart goes top to bottom (`TD`): left
  to right, it is soon wider than the page, and scrolls.
  Each opens large, from its button or by a click on it (`assets/js/enlarge.js`),
  called by the heading it is under. There it is half as large again as on the page,
  or as wide as the box, and never smaller than on the page: a tall one starts at
  its top and scrolls, and a button shows it whole.
- **Images** are the enrollment page's, in `docs/images/`, each in light and dark.
  `pnpm docs:pictures` takes them all again, in a few seconds, from the page's own
  views and invented data (`scripts/enroll-pictures.ts`). Do so after a change to
  the page, on a Mac: its fonts are the system's. A doc shows one like this,
  outside a list, and the build fails on any other:

  ```html
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="images/users-dark.png">
    <img alt="What it shows" src="images/users-light.png">
  </picture>
  ```

**For AI agents,** each doc is on the site as Markdown too, at its page's address
with `.md` in place of the final `/`: `/docs/auth/tokens.md`. `/llms.txt` lists them
all, with their descriptions, as <https://llmstxt.org> says. Hugo makes both from the
same files (`layouts/docs/page.md.md`, `layouts/home.llms.txt`), with each link to
another doc pointing to its Markdown.

`/docs/` links to the guide for one computer, then lists every page. The home
page, `layouts/home.html`, is the only one with words of its own: when a fact it
repeats changes in the docs, change it too. The commands it shows are the
ones of that guide, `docs/setup/on-your-computer.md`, taken from it.

## The check

`build` and `check` fail on:

- an error or a warning from Hugo, or a style Tailwind can't build;
- a doc that is in neither list of `docs.toml`, one that is listed and isn't
  there, or one without a row in `docs/README.md`;
- a `**Homebrew**` or an `**npm**` that can't become a tab, as the other isn't
  beside it;
- a link to a page, an anchor or a file of the repo that isn't there. Links
  to other sites aren't followed;
- a link to a development address, such as `localhost`. In a code block it
  is fine;
- anything loaded from another host: by a tag, a style, or an address in a
  script. What is in `vendor/` isn't read;
- a page without the exact policy that tells the browser to load from this site
  only (`Content-Security-Policy`, in `layouts/baseof.html`; a change to it goes
  in the check too). It is what holds the files in `vendor/`, and anything the
  check can't see;
- a doc without its Markdown, one that `llms.txt` doesn't list, or a broken link in
  either;
- a page without a description, its own address, or its social card; an id
  used twice; a sitemap that isn't the list of the pages.

The first is Hugo's, and so is a doc that isn't there or has no row. A doc in
no list is found by `scripts/website-docs.ts`, in any folder of `docs/` but
`decisions/` and `plans/`, and so is a name without its pair. The rest is in `scripts/website-check.ts`. Both have
tests.

It says nothing about how the site looks. After changing a template or a
style, look at each kind of page (home, `/docs/`, a doc with a wide table, one
with a diagram, a wrong address) on a phone's width and a wide one, in both
themes, and with the keyboard alone.

## Publishing

`.github/workflows/website.yml` builds the site and puts it on GitHub Pages:

- **with each release,** by itself, once the image is published
  ([docs/releasing.md](../docs/releasing.md)). Not with a pre-release, nor with
  a patch to an older minor: the site stays on the newest full release;
- **by hand:** Actions, website, Run workflow, on `main`, with what to publish
  in `ref`: `main` unless you change it, a release's tag, or a branch. A tag
  from before there was a website can't be built. Before publishing `main`,
  check that its docs describe nothing unreleased ([below](#a-fix-between-releases)).

Don't start one by hand while a release runs: they don't wait for each other,
and the site is of whichever ends last.

A run that fails leaves the site as it was. To go back to what a release
said, publish its tag.

### A fix between releases

The site describes the version people install, so what is on `main` alone
isn't on it. To publish a fix to the docs before the next release:

1. Merge the fix to `main` as always, so that the next release has it.
2. See what else changed in the docs since the release:
   `git diff v0.9.0 origin/main -- docs README.md website`.
3. **If nothing there is about something unreleased,** run the workflow with
   `ref` as it is, `main`.
4. **If something is,** make a branch from the tag with the fix alone, push
   it, and run the workflow with the branch as `ref`:

   ```sh
   git switch -c docs/fix-on-the-site v0.9.0
   git cherry-pick <the fix's commit>
   ```

   Then delete the branch. The next release publishes over it.

### The settings, once

They aren't in the repo:

- **Settings, Pages:** "GitHub Actions" as the source, the custom domain, and
  "Enforce HTTPS" once GitHub has the certificate. A `CNAME` file isn't
  needed: Pages ignores it when a workflow publishes.
- **Settings, Environments, `github-pages`:** `main` only, under "Deployment
  branches and tags". No tag: a release's run is one of `main`.
- **The domain's DNS:** a `CNAME` record from the site's name to
  `carlosrberto.github.io`, with no proxy in front, or GitHub can't get the
  certificate.

## The look

An account book: paper with blue rules, red for money that went out, and the
double line that accountants draw under a total. That line is also for where
you are, and under a table's head. The social card adds the red double rule at
the margin.

- **The logo** is a chat bubble ruled like that book, `static/favicon.svg`. The
  header uses its symbol `mark`. Its margin and its two thin lines are on whole
  pixels at 16 pixels, the size of a browser's tab: keep them there.
  `static/apple-touch-icon.png` is the same, 130 pixels wide in the middle of a
  square of 180, on `#e8f0fc`.
- **Every page has one width,** and one room at its sides: `--page` and `--edge`,
  in `assets/css/main.css`. The header and the footer take theirs from them too,
  so the logo stays where it is from one page to the next.
- **Colors** are variables at the top of `assets/css/main.css`, each a pair for
  light and dark. Text has a contrast of at least 4.5 to 1 in both.
- **The theme** follows the system until someone uses the switch
  (`assets/js/theme.js`), which stores the choice in their browser.
- **The demonstration** on the home page is a chat (`_partials/demo.html`),
  played once by `assets/js/demo.js`, in a box that scrolls by itself. It waits
  while someone reads what came before, or has a tool call open. The whole
  conversation is always in the page, and it doesn't play for someone who asked
  for less motion.
- **Its tool calls** are in `demo/`, numbered in their order: a file for what
  each tool is sent, and one for part of what it answers. A unit test
  (`scripts/website-demo.test.ts`) makes them with the real tools over an
  invented budget. It fails when one isn't what its tool takes or answers, and
  when the chat says an amount or a day that isn't in them.
- **A doc's page** fills what the menu and "On this page" leave, and its text,
  tables, code and diagrams end at the same edge. Those two columns grow with the
  window so that a line has some 85 characters on a wide screen, and rarely more
  than 95. A page without "On this page" goes to the page's edge, but its text
  stops at 48rem.
- **A table with no room for its columns,** as on a phone, shows each row as a
  block: the first cell as its title, then the others, with their column's
  name when there are more than two.
- **Besley** is for headings, and for what a person says. **Atkinson
  Hyperlegible** is for everything else: it was drawn so that `0` and `O`, or
  `1`, `l` and `I`, can't be taken for each other.
- **Without scripts** the pages read the same, with no search, switch, tabs or
  Copy buttons, and a diagram shows its source, with no button to enlarge it.
- **The social card** is `social-card.html`. After changing it, or the logo, make
  its picture again, in this folder:

  ```sh
  chrome --headless --window-size=1200,630 --hide-scrollbars \
    --screenshot=static/social-card.png "file://$PWD/social-card.html"
  ```

## From others

In `static/vendor/`, each with its license beside it, and published with it.
Everything else here was written for this repo or by its maintainer.

| what | version | license | from npm's |
| --- | --- | --- | --- |
| Besley | 6.0.0 | SIL Open Font License 1.1 | `@fontsource-variable/besley` |
| Atkinson Hyperlegible Next | 6.0.0 | SIL Open Font License 1.1 | `@fontsource-variable/atkinson-hyperlegible-next` |
| Atkinson Hyperlegible Mono | 6.0.0 | SIL Open Font License 1.1 | `@fontsource-variable/atkinson-hyperlegible-mono` |
| Mermaid | 13.0.0 | MIT | `mermaid` |
| GitHub's mark, from Octicons | 19.44.0 | MIT, and GitHub's trademark | `@primer/octicons` |

The fonts are the package's `files/<name>-latin-wght-normal.woff2`,
Mermaid is its `dist/mermaid.min.js`, and the mark is Octicons'
`build/svg/mark-github-16.svg`, none of them changed. To update one, download
the package with `npm pack`, which checks what it gets against the registry,
copy the file and the license, and change the table.

The mark is a trademark of GitHub, which the MIT license doesn't cover.
[GitHub's terms](https://brand.github.com/foundations/logo) allow it on a link
to a project there, unaltered, and in black or white. So it is in the header's
link alone, and doesn't take the page's colors.
