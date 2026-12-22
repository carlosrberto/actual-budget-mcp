# 0021. A stored key is sealed to its row, with a key kept in another file

Date: 2026-12-22
Status: accepted; taken by default, and confirmed by the user on #21

## Context

An Actual API key opens a budget and can change it (0019). With the
principals file each is in a file of its own that only the person's worker
reads (0007). A page that takes keys has to keep them, for everyone, in one
file that gets backed up.

OWASP's
[Cryptographic Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Cryptographic_Storage_Cheat_Sheet.html)
asks for an authenticated mode, GCM first, with a 256-bit key ideally, and
for the key to be stored apart from the data.

## Decision

- **AES-256-GCM, by `node:crypto`,** with a random 96-bit nonce for each
  sealing and the full 128-bit tag. What is sealed is the person's API key
  and, if the budget has one, its encryption password.
- **Sealed to its row.** The additional data is the version of the format
  and the row's id, issuer, claim, identity, Actual server, Sync ID, and
  whether writes are on. Someone who can write to the database, but hasn't
  the sealing key, can't move a key to another person's row, give a row to
  another identity, point a key at a server of their own, or turn writes on:
  the row no longer opens. Changing any of these seals again.
- **A worker already made for the row doesn't outlive it.** The row is opened
  as a worker starts, not at each request; so each request compares a digest
  of all of the above, the sealing key's id and the sealed bytes with that of
  the row the worker source was made for (0025). And a row whose id isn't the
  one made from its issuer, claim and identity is refused when it is found.
- **The sealing key is a file,** `ACTUAL_ENROLL_KEY_FILE`: 32 random bytes in
  base64url, made by `enrollment new-key`. The file isn't made by the server
  at start: a lost one would be silently replaced, and every row lost. Its
  path may not be in the database's folder, so that one backup or one mount
  doesn't take both by accident: the server refuses to start. For the same
  reason `enrollment backup` refuses to write into the key file's folder.
- **Rotation is a list.** The file has a key per line. The first seals; all
  open. To rotate: put a new line first, restart, and the server seals every
  row again in one transaction before it listens; then drop the old line and
  restart. Each row names its key by the first 8 bytes of the key's SHA-256.
- **A row that names a key not in the file refuses to start.** It is the
  wrong file, or a line dropped too early. A row that names a known key and
  doesn't open was changed or damaged: that person is refused, and the log
  has their id; the others are served.
- **Opened only to start that person's worker.** The main process opens the
  row as it starts a worker, sends the key over that worker's private
  channel, as in the one-person form (0007), and keeps no reference. A worker
  never gets the sealing key: it runs Actual's library, and that key opens
  everyone's.

## What each thing gives

| who has | gets |
| --- | --- |
| the database, or a backup of it | who is enrolled (identity, the name shown), their Sync IDs, whose writes are on. No Actual key |
| the sealing key alone | nothing |
| both | every enrolled person's Actual key |
| write access to the database only | can remove people, undo an admin's "disabled", or put back an older whole row; can't use or redirect a key |
| the running server, or its user on the machine | everything, as whoever runs it always could |

## Alternatives

- **No encryption, and file permissions.** A backup then holds everyone's
  keys in plain text.
- **SQLCipher or an encrypted disk.** The first is another native build. The
  second is worth having, and doesn't cover a backup or a copied file.
- **The sealing key in an environment variable.** It shows in the container's
  description. Every other secret over HTTP is already a file.
- **A data key wrapped by a key of a KMS.** Right at a larger scale. Here it
  would be a service to depend on; the seal's interface leaves it its place.
- **A key made from the person's own password or token.** It would hide keys
  from the server at rest, but an MCP request carries nothing stable to make
  one from.

## Consequences

- Losing the sealing key loses the stored keys: everyone pastes a new one.
  It must be backed up, apart from the database.
- Rotating the sealing key protects what is written from then on. If both
  files leaked, the keys themselves must be revoked in Actual.
- A backup holds people who were removed after it was made. Removing yourself
  here isn't revoking: the page says to delete the key in Actual too, which
  makes every copy of it worthless.
- A row whose id is changed, or that is deleted, in the file rather than
  through the page is refused from the next request on, but a read already
  under way ends by itself: nobody can ask by that id any more, which is what
  would stop it. What was kept to start its workers stays in memory until the
  server stops, with the key in it still sealed.
- Unlike with the principals file, a person's key passes through the main
  process, for a moment. It is never kept there, and never beside another's
  in one worker.
