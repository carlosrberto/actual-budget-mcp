# 0025. The file and the database serve side by side, and neither wins

Date: 2026-12-22
Status: accepted; taken by default, and confirmed by the user on #21.
Refined by [0036](0036-several-budgets-through-one-connection.md): each of a
person's budgets has a stamp

## Context

Existing deployments have a principals file. Groups, stdio and `tokens` need
it. A deployment may turn the page on and have both, and the same person may
end up in both.

## Decision

- **A request is looked for in both.** One match is that person. Two are a
  refusal, `ambiguous-identity`, as two entries of a file already are. There is
  no precedence: either choice would, some day, silently open the budget that
  wasn't meant.
- **While the database can't be read,** the file's people are served all the
  same, someone who is in both included: that they are can't be told then, and
  the budget they get is the one whoever runs the server gave them.
- **A person comes with a stamp** of all that their worker is started with,
  and a source is kept only while the stamp is the same. For someone enrolled
  it is the row's revision and a digest of everything the row's seal covers
  (0021). The revision alone wouldn't do: it is a column like the others, and
  someone who changes a row in the file can leave it as it was.
- **The page doesn't let it happen:** whoever is in the file is told that their
  access is set by whoever runs the server, and can't enroll. If the file gains
  an identity the database has, the server starts, refuses that person, and
  logs a warning with both ids. The others don't pay for it.
- **Moving from the file to the page** is by enrolling: take the entry off the
  file, restart, and the person signs in and pastes a key. The old key is then
  deleted in Actual. Nothing imports a file.
- **The principals file becomes optional** with the page on. As the container
  image names one, `ACTUAL_PRINCIPALS_FILE` set but empty then means none. A
  path to a file that isn't there still refuses to start. A file whose entries
  have no `oidcIdentity` is accepted, since the page can bring people.
- **An empty database starts,** and serves nobody until someone enrolls. That
  isn't an empty configuration: the rule of who may (0023) is required.
- **stdio never reads the database.** It serves one person, from the file or
  the environment. Any `ACTUAL_ENROLL_` variable without HTTP refuses to start.
- **A person's key goes only to the server it was given for.** The row has its
  address. If `ACTUAL_ENROLL_SERVER_URL` changes, the rows with the old one are
  refused (`server-changed`), a warning at start says how many, and the page
  asks those people for a key again.

## Alternatives

- **The file wins,** or the database does. See above.
- **Refuse to start when a person is in both.** The file's own duplicates do
  that, but there one author can mend the file. Here one person's enrollment
  would keep everybody out.
- **Import the file's people.** A command that reads everyone's keys, to save
  each a minute once. It can be added.
- **Move everything to the database.** stdio and simple setups would need a
  sealing key and a command to write rows.

## Consequences

- A person who moves is without access between the restart and their enrolling,
  and an admin turns their writes on again.
- Changing how the server reaches Actual, even only the name, asks everyone
  for a key again.
- The people of the `oidc` mode are looked up at each request, no longer a map
  made at start; the file's part is still read once.
