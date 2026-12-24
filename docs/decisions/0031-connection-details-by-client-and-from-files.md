# 0031. The connection details are grouped by AI client, and a value may be in a file of its own

Date: 2026-12-23
Status: accepted

Supersedes the shape of the list, and "it is a secret as a whole", in
[0027](0027-connection-details-are-a-list.md). The rest of 0027 holds: an
optional file, read once at start, shown only to someone enrolled and not
disabled or in the principals file, never the page's own client.

## Context

0027's list is flat: `{ "label", "value", "secret"? }`, shown in order under
the server's address. With several AI clients, each needing its own client ID,
secret and a step or two, a flat list reads as one long column where nobody can
tell which line is for their client. And with a secret's value in the list, the
whole file is a secret, so it can't be kept with the rest of the configuration
in version control.

## Decision

- **An optional `client` on each entry,** text like a label. Either every
  entry has one or none has: a list half grouped would leave entries outside
  any client. A client's entries are together; one named again after another
  refuses to start, so each client is shown once. The page shows the address
  once, at the top, then a box per client, in the file's order, with the
  client's name as its heading. A list with no `client` is shown as in 0027.
- **An optional `note`:** the value is text to read, such as what to do next
  in the client, not a value to copy. A note can't be a `secret`: a note is
  always shown, a secret only when asked for.
- **`valueFile` instead of `value`:** the path of a file holding the value,
  relative to the details file's folder, as the principals file's
  `apiKeyFile` is. Exactly one of the two. It is read once at start, without
  one final line break (`\n` or `\r\n`, as `ACTUAL_ENROLL_CLIENT_SECRET_FILE`
  is read), and must then be a value as the list's own are. A file missing,
  unreadable, or whose value isn't one refuses to start.
- **A value, a label and a client are one line** of at most 2000 characters,
  not blank, with no control character, whether in the list or in a file. The
  page shows a value in a box that doesn't keep line breaks, so a value of two
  lines would be shown joined and copied wrong, without anyone noticing. JSON
  can carry a `\n` in a `value` too, so the list's own values are held to the
  same rule; a list that 0027 took with a line break in a value now refuses to
  start, rather than show it wrong.
- **A value file can't be one of the server's own secrets:** the enrollment
  database (and SQLite's files beside it), the sealing key file, or the page's
  client secret file. They are compared by the name given, with every link
  followed, and in the folder's real place, so a link doesn't get around it.
  0027 already says the details are never the page's own; with a path in the
  list, a slip would otherwise show the sealing key to everyone enrolled. The
  file is refused before it is read.
- **An error names the entry's place,** never a value, a file's content, or a
  file's path; the principals file says no path either, as it may say more
  about the host than whoever reads the error needs.

## Alternatives

- **A list of clients, each with its own list,** `[{ "client", "details": [...] }]`.
  Clearer as JSON, but a second shape for the same file; a `client` on each
  entry keeps the files written for 0027 working.
- **Entries without a client among those with one, shown to every client.**
  That needs a rule for where they go on the page; refusing the mix is simpler,
  and the address is already what every client shares.
- **Requiring `secret` with `valueFile`.** A file is also useful for a value
  that is only long, or kept elsewhere; whether to hide it is a separate
  choice.
- **Naming the path in an error.** Easier to fix, but unlike every other
  file this server reads.

## Consequences

- With every secret in a `valueFile`, the details file holds no secret and can
  live in version control; the value files are as secret as what is in them.
- A value file changed takes a restart, as the details file does.
- Grouping is by exact name: `Claude` and `claude` are two clients.
