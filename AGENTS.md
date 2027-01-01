# AGENTS.md

Guidance for coding agents working in this repository. `CLAUDE.md` is a
symlink to this file, so Claude Code reads the same content.

## What this is

An [MCP](https://modelcontextprotocol.io) server for
[Actual Budget](https://actualbudget.org), built for **several people
on one deployment**. Each person reaches only their own budgets, with
their own Actual credentials, whichever AI client they use (Claude,
Claude Code, ChatGPT first). Read-only unless a person's writes are
turned on.

The repo is public (since 2026-12-21) and before 1.0: the tools, the
configuration and the files may still change. Start with the [open
issues](https://github.com/carlosrberto/actual-budget-mcp/issues) (`gh
issue list`), which are the work to do (see [Tracking
work](#tracking-work)) and have the design of what isn't built yet.
Decisions already taken are in
[docs/decisions/](docs/decisions/README.md).

## The invariants

These hold in every version, and a change that weakens one needs a
decision record first:

- **A person reaches only their own credential and budgets.** Each
  person's Actual credential is used only for that person's requests,
  and never shared between people in the same process state. The one
  exception is a deployment that gives a budget to a group (decision
  0016): the group is then one person here.
- **Fail closed.** Anyone not listed, in the principals file or by
  enrolling under the rule whoever runs the server set, is refused. An
  empty or invalid configuration refuses to start; it never means
  "everyone".
- **Never guess who someone is.** A request matching no person, or more
  than one, is refused.
- **Read-only by default.** Write tools are off unless configured on,
  per person. A person who enrolls themselves can't turn their own on; an
  admin does.
- **No secret in a log, an error or a test fixture.** Tokens, Actual
  credentials and tool arguments are never logged; a log names the
  person, the tool and the outcome. A stored Actual credential is
  encrypted, and its key is kept apart.
- **Modules, not special cases.** An auth mode, an AI client's quirk or
  a tool is a module behind an interface. Adding one must not change
  the others.

## Working rules

- **English only** in code, comments, docs and commit messages.
  Conversation may be in any language.
- **Modular, easy to extend, easy to test.** Every change is judged by
  this, and reviewers report it like any other finding:
  - small modules with one job each, talking through narrow
    interfaces, never through another module's internals;
  - dependencies passed in (the adapter, a clock, a logger, config),
    not imported as singletons or read from the environment deep in
    the code, so a test can hand in a fake;
  - logic as plain functions over plain data (formatting an amount, a
    balance, a date range), tested without Actual, the network or the
    file system; only the adapter and the transports touch the outside
    world;
  - a new tool, auth mode or client quirk is a new module registered
    in one place, without editing its neighbours;
  - clear names, short functions, comments that say why; no
    cleverness a reader has to decode.
- **Read the source of the version actually used.** Actual's API, the
  MCP SDK, an OAuth library: check the code or docs at the pinned
  version before relying on a behaviour, and say in a comment or
  commit what was read. Never guess a behaviour.
- **Prove it against a real Actual.** Tests that matter run against a
  real Actual server in a container, seeded with test budgets for at
  least two people. Unit tests are for logic, not for "it works".
- **No real data.** Fixtures, examples and docs use invented budgets,
  people and amounts. Never paste a real budget, account name or
  transaction into the repo.
- **Tools are named by [the rule](docs/tool-names.md)**, `<verb>_<noun>`;
  the verb decides the hints, and a test fails on a tool outside it.
- **Diagrams where they help.** When a flow or a structure is easier
  seen than read, the doc gets a Mermaid diagram (GitHub renders them):
  a request's path through the layers, a worker's life, an auth flow
  as a sequence diagram, who holds which secret. One diagram per idea,
  next to the text it explains, and kept true in the same commit as
  the code it shows; the text still says everything the diagram does.
- **Requirements stand on their own.** Docs, code, comments, tests and
  commit messages say what this server must do and why, in terms of
  Actual's behaviour ("a split child updated without its amount becomes
  0"), and cite Actual's source and docs as the reference.
- **Docs say how things work now, not how they used to.** A doc,
  README, comment or diagram describes the current behaviour: no before
  and after, no "used to", no story of how it got here. When a change
  replaces something, rewrite the pages that describe it instead of
  adding a note about the old way. What changed and why goes in a
  decision record and the commit message; decision records are history
  by design.
- **Docs speak to one reader:** whoever sets up and runs the server.
  "You" is always that person, and the people they invite are "your
  users". Inviting them is a tip, not the focus.
- **Docs keep no record of trials:** not what was tried by hand, where or
  when. They are written for any OIDC provider, and a provider is named
  only as an example or in a table of several.
- **Never print a secret** while working: not an env file, not a
  credential, not a token. Check one with a length or a hash.
- **Never ask for or handle the maintainer's own Actual key or
  budget.** Tests and checks use the seeded test budgets; trying
  something against a real budget is the maintainer's step, in the
  issue's `## For the user`.
- **Nothing about a particular deployment.** The repo is public and
  generic: no hostnames, addresses, provider instances or people of any
  real deployment, in code, docs, examples, tests, issues or commits.
  Use invented ones (`auth.example.com`). Don't name other Actual MCP
  projects either.
- **Designs and decisions.** The design of work that isn't built yet is
  in its issue, kept current while working on it, and never a file in the
  repo. A choice that is costly to reverse (a language, a library, an auth
  design, a storage format) is a numbered record in `docs/decisions/`, in
  the same commit as the change it explains. How the finished work works
  is in the docs and in the folders' READMEs.
- **Commit messages follow
  [Conventional Commits](https://www.conventionalcommits.org/):**
  `type(scope): summary`, imperative and lowercase, no final period,
  under about 72 characters; the why in the body, wrapped at 72. A
  breaking change gets a `!` and a `BREAKING CHANGE:` line.
- **Linear history on `main`.** Branches are rebased onto `main` and
  merged with a fast-forward; no merge commits.
- **No AI attribution in commits:** no `Co-Authored-By` or
  "generated with" lines.
- **Git hooks check a commit,** and `pnpm install` turns them on: the lint,
  over the folder as it is and not what is staged, and the message by the
  rules above. Don't skip them (`--no-verify`, or `HUSKY=0`): the
  `commits` workflow checks the messages again. What passes, what only
  warns, and what husky changes in git's configuration for every worktree:
  [docs/committing.md](docs/committing.md).
- **A squash's title and description become the commit,** and nothing
  checks them until they are on `main`: whoever merges reads them first. A
  person's PR is better rebased.
- **A branch per piece of work, in a git worktree**, so `main` stays
  checked out. The branch is `<type>/<a-few-words>`, its type one of
  the commit types above (`feat/details-by-client`), and the worktree
  is `.claude/worktrees/<the same, with - for />` (ignored by
  `.gitignore`); install dependencies fresh there (`pnpm install`),
  never a symlinked `node_modules`. One session per worktree: never two
  writing in the same folder.
- **Commit or push only when asked.** The maintainer pushes, and merges
  release PRs.
- **Several pieces at once meet on `integration`,** a local branch in the
  worktree `.claude/worktrees/integration`, when the maintainer has agreed
  to it. New work starts from it. Only the session that leads the work
  merges there, one piece at a time: reviewed, its findings answered,
  rebased onto it, every test passed after the rebase, then a
  fast-forward. It is never pushed; the maintainer fast-forwards `main` to
  it, or to any finished piece on it.

## Tracking work

Files hold what is true; GitHub issues hold the work.

- **In the repo:** how it works (the docs and the READMEs), the choices
  and their reasons (`docs/decisions/`), the rules (this file). They
  change in the same commits as the code.
- **In issues:** one per task that fits a session, or a few. An issue has
  the design: what it builds and why, what is out of scope, and the
  choices to confirm. It has a `## Done means` checklist and, when
  something waits on the user (an Actual credential, connecting a client),
  a `## For the user` checklist with the `waiting-on-maintainer` label.
- **The board,** [actual-budget-mcp](https://github.com/users/carlosrberto/projects/2)
  (public), shows each open issue's state:
  - **Proposals:** an `idea`, not agreed on yet; accepted, it moves to
    Todo, and turned down, it is closed with the reason;
  - **Todo:** agreed, not started; a new issue lands here by itself;
  - **In Progress:** moved by hand when a session starts on it;
  - **Waiting on maintainer:** the next step is the maintainer's alone
    (a decision, an approval, a credential, a step in a UI). The
    issue's `## For the user` says exactly what, and it has the
    `waiting-on-maintainer` label. When that is done, it goes back to
    In Progress;
  - **Done:** closed, by itself.
  An agent that starts, blocks or finishes an issue moves its card in
  the same session (`gh project item-edit`).
- A commit or PR that finishes one ends its subject with `(#N)`.
- **Agents open issues only when the user asks.** An idea that comes up
  mid-task goes in a comment on the current issue.
- **Milestones** group the roadmap: "Read-only server" for the server and
  its read-only tools, "Write tools" for the tools that change a budget. A
  new issue of either goes in its milestone.
- **Labels** say what kind of issue it is: `enhancement` (work agreed
  on), `bug`, `idea` (not agreed on yet), `waiting-on-maintainer`.
- **Releases** are release-please's: the Conventional Commit types since
  the last release pick the version (`feat` a minor, `fix` a patch,
  before 1.0), and merging its release PR publishes the image, the npm package
  and Homebrew's formula, with no other approval ([docs/releasing.md](docs/releasing.md)).

## Reviews

Each issue's work is reviewed by **a separate, clean session** before
the issue closes: one that did not write the code.

- **The implementing session** finishes the issue's checklist except
  the review, commits, and says on the issue what it built, what it
  checked and what it left out.
- **The reviewer** reads the issue, the decision records and the diff,
  and runs the tests. It checks the invariants above first, then
  correctness against Actual, then whether the code is modular, easy to
  extend and easy to test (the working rule above), then the rest. It
  posts its findings as one comment on the issue, each with where, what is
  wrong, and why it matters, most severe first. It does not change the
  code.
- **The implementing session** fixes each finding or answers why not,
  on the issue. Then the issue closes.

## Layout

```
src/
  transport/      MCP over stdio or Streamable HTTP; nothing about people
  auth/           a request to a principal or a refusal; one module per mode
  enrollment/     the page where people enroll themselves, and what is kept
                  of them; optional, and nothing about MCP
  connections/    the apps people connect and the tokens this server gives
                  them, in the `oauth` mode; nothing about how one signs in
  passkeys/       the accounts of people who sign in to this server itself, with
                  a passkey; nothing about the page or the apps
  storage/        the database's file, and the sealing keys and seals; nothing
                  about whose tables are in it
  principals/     the principal map, the pool, a worker process per person
  actual/         the Actual adapter: the only code that uses @actual-app/api
  tools/          the MCP tools: reads, and changes for whoever has writes
                  on; nothing about auth or MCP
  testing/        fakes for unit tests; not in the build
  cli/            the `setup` command: connects a budget to an AI app on this
                  computer, and edits what it saved, with questions;
                  the `token` command: makes, lists and revokes tokens;
                  `enrollment`: a new sealing or signing key, an admin's link,
                  and a backup;
                  and `health`, the image's health check
  log/            the log: JSON lines on stderr, typed fields only
  config.ts       configuration from the environment, read once; the
                  one list of variables, which docs/settings.md follows
  cookies.ts      every cookie: its name, and how it is set and read
  limits.ts       how much runs at once, and how often for one id
  startup-check.ts  opens the budget once before serving; hints per error
  http-access.ts  an HTTP request's person, then the handler over their budget
  main.ts         wires the server; the only place that picks implementations;
                  never loads Actual's library (process-boundary.test.ts)
  worker.ts       a person's worker process: the adapter, their credential
  index.ts        the entry point: checks Node, then loads main.ts or cli/
test/             end-to-end tests against a real Actual
test/seed/        the budgets they run on, and the cases these must have
test/image/       the smoke test of the built container image
test/package/     the smoke test of the packed npm package
test/archive/     the smoke test of the archive that Homebrew installs
website/          the website, built from README.md and docs/ (decision 0043);
                  its README has how to see it, change it and publish it
scripts/          what a workflow runs that is worth testing, the archive and
                  the formula for Homebrew, the website's commands and its check,
                  the docs' pictures, and the rules for a commit message
.husky/           the git hooks: lint, and the commit message
mise.toml         Node and pnpm for mise, as package.json pins them
commitlint.config.ts
                  what a commit message must be, for the hook and for CI
Dockerfile        the image: HTTP, not root (decision 0013)
docs/README.md    the index of the pages below, for whoever uses the server
docs/setup/       step by step, a page per setup, each complete by itself;
                  what changes with a sign-in provider of your own; and what
                  to give an AI agent to do it
docs/troubleshooting.md
                  every error, and what to do; other pages link here
docs/examples.md, docs/tools.md, docs/writes.md
                  what to ask; what the tools answer, change and refuse;
                  turning changes on
docs/install.md, docs/container.md
                  Homebrew and npm, for one computer; the image, for a server
docs/building.md  building it from source
docs/settings.md, docs/principals.md
                  every variable; the file that lists several people
docs/auth/        the reference of the three auth modes over HTTP
docs/inviting.md  adding people to a server, and removing them
docs/enrolling.md the page where people enroll: their budgets, its admins,
                  backups, changing the sealing key, setting it up
docs/images/      the enrollment page's pictures, taken by a script
docs/clients/     a page per AI client, from its official docs, linked
docs/actual-key.md, docs/how-it-works.md, docs/privacy.md
                  the key every mode needs; the layers, a worker's life
                  and the secrets, drawn; where the answers go
docs/committing.md
                  the git hooks, and what a commit message must be
docs/releasing.md how a release is made, and the settings it needs
docs/decisions/   numbered decision records
.github/workflows/ci.yml        lint, typecheck, test, build, the smoke
                                tests of the image, the npm package and
                                Homebrew's archive, and the website's check,
                                on push and PR
.github/workflows/commits.yml   the messages of the new commits, on push
                                and PR
.github/workflows/release.yml   release-please, then image.yml, then
                                package.yml, website.yml and homebrew.yml
.github/workflows/renovate.yml  dependency updates (decision 0014)
.github/workflows/image.yml     a release's image: build, test, attest, tag
.github/workflows/package.yml   a release's npm package: pack, test, publish
                                (decisions 0032 and 0048)
.github/workflows/homebrew.yml  a release's archive for Homebrew: build, test,
                                attach, start the tap's Bump (decision 0049)
.github/workflows/website.yml   the website: build, check, publish on GitHub
                                Pages; with a release or by hand, never on a
                                push (decision 0043)
```

Each layer folder has a `README.md` saying what belongs in it and what
it must not know. Unit tests sit next to the code as `*.test.ts`.

Lint enforces these boundaries: only `src/actual/` may import
`@actual-app/api`, only `src/storage/database.ts` `node:sqlite`, only
`src/connections/authorization-server.ts` `oidc-provider`, only
`src/passkeys/webauthn.ts` `@simplewebauthn/server`, and
`src/tools/` may not import `auth/`. `src/storage/`, `src/cookies.ts` and
`src/limits.ts` may import none of `connections/`, `passkeys/` and
`enrollment/`, and `src/connections/` and `src/passkeys/` neither each other
nor `enrollment/`, which may import them all
(`biome.json` overrides; a later one replaces an earlier one's options for
the same files, so it repeats what still holds). `console` is a lint error
everywhere: over stdio, stdout is the MCP channel, and the log (`src/log/`)
writes to stderr.

## Commands

pnpm's version is pinned in `package.json` (`packageManager`). If the
installed pnpm can't switch to it, run it as `npx pnpm@<version>`. With
mise, `mise install` gets it and the pinned Node, from `mise.toml`; only in
its paranoid mode does mise ask for `mise trust` first.

```
pnpm install     install, from the lockfile, and turn the git hooks on
pnpm lint        Biome: lint and format check; warnings fail too
pnpm typecheck   tsc, strict, no emit
pnpm test        Vitest, once: unit and end-to-end; needs Docker and Chrome
pnpm test:unit   the unit tests only, no Docker
pnpm test:image  the smoke test of the image named by IMAGE
pnpm test:package  the smoke test of the tarball named by PACKAGE; no Docker
pnpm test:archive  the smoke test of the archive named by ARCHIVE; no Docker
pnpm exec commitlint --from origin/main --verbose
                 check the messages of this branch's commits
pnpm website:serve  the website at http://localhost:1313; it and the next
                 two need hugo and tailwindcss (website/README.md)
pnpm website:check  build it and check its links, anchors and menu, in a
                 folder removed afterwards
pnpm website:build  the same, into website/public
pnpm docs:pictures  take the docs' pictures of the enrollment page again, after
                 changing it; needs Chrome (website/README.md)
pnpm build       clean dist/, compile src/ to it; no output on a type error
```

The end-to-end tests start a real Actual in a container
(Testcontainers), which removes it afterwards; anything a session
starts by hand in Docker, it removes before it ends.

`pnpm format` fixes what it can. Biome doesn't format Markdown here:
the docs are wrapped by hand.
