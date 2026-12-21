# 0011. A person's tokens are hashes in a file, administered with a CLI

Date: 2026-12-21
Status: accepted

## Context

Over HTTP the server has to know who is asking. The first auth mode,
`tokens`, is a bearer token per person, for clients that send a fixed
header (Claude Code) and for gateways that forward one. A token opens a
person's budget to whoever holds it, so:

- the server must not need it in plain text;
- one must be revocable by itself, at once;
- no token configured, or a token for no one or for two people, must
  let no one in.

## Decision

- **A token is `abm_` and 32 random bytes in base64url.** The prefix
  makes a leaked one recognisable.
- **The tokens file (`ACTUAL_TOKENS_FILE`) holds each token's SHA-256,**
  with the principal it is for, a name and when it was made: JSON,
  strict, like the principals file. A plain hash is enough: slow,
  salted hashes protect secrets that can be guessed, and 256 random
  bits can't be. The token is printed once, when made.
- **The hash of what is presented is compared with every entry's**
  (`crypto.timingSafeEqual`), with no early end. More than one match is
  a refusal.
- **A person may have several tokens,** one per device, so one can be
  revoked or replaced without touching the others.
- **The file is read again for each request** that carries a
  well-formed token. A revoked token stops at once, with no restart, no
  file watcher and no cache to go stale. The file is a few hundred
  bytes, next to a budget download. A request already let in finishes;
  no stream outlives its request, since none is opened to announce
  changes (0012).
- **Two failures, told apart.** A missing or bad token is a 401. A file
  that can't be read or parsed is a 503 for everyone: nobody gets in,
  and nobody is told a good token is bad.
- **At start, more is refused:** no file, no tokens, or a token for a
  person the principals file doesn't have. While running, an empty list
  is just everyone refused, and an unknown person is a 403.
- **The CLI is the only administration:** `token create`, `token list`,
  `token revoke`, in the same program and with the same variables as the
  server. No HTTP endpoint touches tokens, so no HTTP bug can mint one.
  A change is made under a lock file and renamed into place: a reader
  never sees half a file, and two changes at once can't undo a
  revocation.

## Alternatives

- **Tokens in plain text, in the file or a variable.** Simpler by one
  command, but whoever reads the configuration or a backup of it is
  everyone.
- **A `tokenSha256` field in the principals file.** One file fewer, but
  the CLI would rewrite a file a person writes by hand, and the
  principals file could no longer be mounted read-only.
- **SQLite,** as the plan first said for issued tokens. It earns its
  place with last-use times, which are a write per request; expiry and
  revocation don't need it. The CLI hides the format, so it can move.
- **The SDK's `requireBearerAuth`.** It refuses a token without an
  expiry (server 2.6.0, `verifyBearerToken`), quietly takes the first of
  several `Authorization` values, and answers a missing token with an
  error code that RFC 6750 (section 3.1) says to leave out.

## Consequences

- Whoever can write the tokens file can let themselves in as anyone in
  the principals file. It needs the same care as the secret files, for
  writing if not for reading.
- The file is its owner's alone when the CLI makes it, and belongs to
  whoever ran the CLI last. Run as another user than the server's, root
  included, it leaves a file the server can't read: a 503 for everyone.
- The CLI replaces the file, so in a container its *folder* must be
  mounted, not the file: a file mounted alone can't be renamed over,
  or keeps showing the server the old one.
- Tokens don't expire, and nothing says when one was last used.
- Adding a person needs a restart, as the principals file is read once;
  adding or revoking a token doesn't.
