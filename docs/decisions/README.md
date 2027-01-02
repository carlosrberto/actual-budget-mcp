# Decisions

Numbered records of choices that are costly to reverse: a language, a
library, an auth design, a storage format, an invariant. A record is
written in the same commit as the change it explains, and never
rewritten afterwards: a later decision that changes it is a new record
that says "Supersedes NNNN", and the old one gets a line "Superseded
by NNNN".

## Template

Copy to `NNNN-short-title.md`, the next number, lowercase words joined
by `-`:

```markdown
# NNNN. <The decision, as a statement>

Date: YYYY-MM-DD
Status: accepted | superseded by NNNN

## Context

What forced a choice, and the constraints that mattered.

## Decision

What was chosen.

## Alternatives

What else was considered, and why not.

## Consequences

What this makes easy, what it makes hard, and what would make us
revisit it.
```

## Records

| # | decision |
| --- | --- |
| [0001](0001-typescript-on-node.md) | TypeScript on Node, with the official MCP SDK |
| [0002](0002-supported-node-versions.md) | Supported Node: the LTS lines from 22.12, each one tested (superseded by 0008) |
| [0003](0003-node-floor-22-14.md) | The Node floor is 22.14, the first with Node-API 10 (superseded by 0008) |
| [0004](0004-opening-a-budget-never-writes.md) | Opening a budget never writes to it |
| [0005](0005-per-person-api-keys-only.md) | A person's Actual credential is an API key scoped to their budgets |
| [0006](0006-mcp-sdk-v2.md) | The MCP SDK is v2: `@modelcontextprotocol/server`, not `sdk` 1.x |
| [0007](0007-a-worker-per-person.md) | A worker process per person, which reads its own credential |
| [0008](0008-one-node-line.md) | One supported Node line, 26; replaces 0002 and 0003 |
| [0009](0009-no-free-text-from-the-library.md) | No free text from Actual's library reaches the log, and no write outlives a copy |
| [0010](0010-a-worker-per-read.md) | A worker per read, and a person's reads take turns in the main process |
| [0011](0011-tokens-as-hashes-in-a-file.md) | A person's tokens are hashes in a file, administered with a CLI |
| [0012](0012-stateless-http-on-node-http.md) | HTTP is stateless, on `node:http`, and checks everything before the body |
| [0013](0013-releases-and-the-image.md) | Releases come from a merged pull request, and the image from the release |
| [0014](0014-an-app-for-the-bots.md) | Renovate and release-please run as our own GitHub App |
| [0015](0015-what-the-tools-count.md) | Tools give Actual's own numbers, define spending once, and say what they left out |
| [0016](0016-oidc-a-resource-server.md) | The `oidc` mode verifies a provider's JWTs, and maps one claim to one person |
| [0017](0017-origins-have-their-own-setting.md) | An `Origin` is allowed by a setting of its own |
| [0018](0018-a-tool-is-named-verb-first.md) | A tool is named verb first, and its verb says what it may do |
| [0019](0019-writes-are-off-and-one-at-a-time.md) | Writes are off, per person, and each is one change by one worker |
| [0020](0020-enrolled-people-in-node-sqlite.md) | People who enroll themselves are rows in SQLite, through `node:sqlite` |
| [0021](0021-keys-at-rest-are-sealed.md) | A stored key is sealed to its row, with a key kept in another file |
| [0022](0022-the-pages-sessions-and-requests.md) | The page signs in by itself, keeps sessions in memory, and trusts no form |
| [0023](0023-who-may-enroll.md) | A rule says who may enroll, and an admin turns writes on |
| [0024](0024-the-admin-view.md) | Admins see people, not budgets, and can only take access away or allow writes |
| [0025](0025-the-file-and-the-database-together.md) | The file and the database serve side by side, and neither wins |
| [0026](0026-the-page-needs-oidc.md) | The page needs the `oidc` mode; `tokens` stays with the command |
| [0027](0027-connection-details-are-a-list.md) | What a client needs to connect is a list from a file, shown once enrolled (its shape superseded by 0031) |
| [0028](0028-update-and-delete-one-plain-transaction.md) | A transaction is updated or deleted only when plain, and only as the call says it is |
| [0029](0029-a-split-is-a-transaction-a-transfer-is-a-tool.md) | A split is made with `create_transaction`, a transfer with a tool of its own |
| [0030](0030-a-new-transaction-is-linked-to-its-schedule.md) | A new transaction is linked to the schedule it pays, and takes nothing else from the rules |
| [0031](0031-connection-details-by-client-and-from-files.md) | The connection details are grouped by AI client, and a value may be in a file of its own (supersedes part of 0027) |
| [0032](0032-an-npm-package-staged-by-the-release.md) | The npm package is staged by the release, after the image, and a person approves it |
| [0033](0033-several-are-marked-cleared-in-one-call.md) | Several transactions are marked cleared in one call, all of them or none |
| [0034](0034-every-check-runs-on-one-linux-machine.md) | Every check runs on one Linux machine, on amd64 (supersedes part of 0013 and 0032) |
| [0035](0035-an-account-is-reconciled-with-the-banks-balance.md) | An account is reconciled by a verb of its own, with the bank's balance and the number to lock |
| [0036](0036-several-budgets-through-one-connection.md) | One person uses several budgets through one connection, each named in the call |
| [0037](0037-rules-fill-in-what-is-left-empty.md) | The person's rules fill in an empty category or notes of a new transaction, and nothing else (supersedes part of 0019 and 0030) |
| [0038](0038-budgeted-amounts-are-set-or-moved-by-what-they-are-now.md) | Budgeted amounts are set, or moved, from what they are now |
| [0039](0039-a-statement-is-compared-and-its-missing-lines-added.md) | A bank statement is compared by this server's rule, and its missing lines are added in one call |
| [0040](0040-schedules-are-changed-paid-and-created-by-five-tools.md) | Schedules are changed, paid and created by five tools, with Actual's own schedule service kept asleep |
| [0041](0041-one-set-of-filters-for-every-report.md) | The report tools share one set of filters, and a filtered total says what it leaves out |
| [0042](0042-several-budgets-on-the-page.md) | On the page, each budget of a person is a row with its own key, writes and name; a change to one stops only its work |
| [0043](0043-the-website-is-built-from-the-docs-with-hugo.md) | The website is built from the docs with Hugo, and published by the release |
| [0044](0044-one-script-on-the-page.md) | The page runs one script of its own, to copy a value and choose a theme |
| [0045](0045-setup-asks-with-clack.md) | A `setup` command connects a budget on a computer, and edits the principals file, asking with Clack |
| [0046](0046-automations-are-worked-out-by-actual-in-a-copy.md) | Budget automations are worked out by Actual in a copy that is thrown away, and only the amounts of the categories named are saved |
| [0047](0047-the-page-shows-its-own-logo.md) | The page shows one picture, its own logo, and one sign-in page suits everyone |
| [0048](0048-the-release-publishes-the-npm-package.md) | The release publishes the npm package, and merging its pull request is the only approval (supersedes part of 0032) |
| [0049](0049-homebrew-installs-an-archive-from-the-release.md) | Homebrew installs an archive attached to the release, from the maintainer's tap |
| [0050](0050-a-refill-is-one-automation.md) | A category is refilled up to an amount by one automation, which Actual stores as two (refines 0046) |
| [0051](0051-categories-are-known-by-name-and-deleted-into-another.md) | Categories are known by their name, and deleted into another; an unknown name gets close ones (refines 0038) |
| [0052](0052-a-rule-is-known-by-what-it-says.md) | A rule is known by what it says, in one line, and one that says more than the tools can write is read-only |
| [0053](0053-payees-are-merged-by-how-many-transactions-move.md) | Payees are merged by saying how many transactions move; `merge` is a new verb (refines 0018) |
| [0054](0054-the-server-gives-apps-its-own-tokens.md) | The server gives apps its own tokens, in the `oauth` mode; the provider only signs people in (supersedes part of 0016) |
| [0055](0055-people-sign-in-with-a-passkey.md) | People can sign in to this server itself, with a passkey and no provider, in the `oauth` mode (supersedes part of 0026 and 0054) |
| [0056](0056-the-release-pr-names-its-version-in-the-docs.md) | The release PR has the docs name the version it releases, in a job of its own (adds to 0014) |
