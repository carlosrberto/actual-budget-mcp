# 0042. Several budgets on the page: a row each, its own key, writes and name

Date: 2026-12-28
Status: accepted; what is under "To confirm" was decided while building
(#34, step 2). Refines [0021](0021-keys-at-rest-are-sealed.md),
[0023](0023-who-may-enroll.md), [0024](0024-the-admin-view.md) and
[0036](0036-several-budgets-through-one-connection.md): what they say of an
enrolled person's budget, key and writes is now of each of their budgets

## Context

[0036](0036-several-budgets-through-one-connection.md) lets one person use
several budgets through one connection, and left the page with one budget
per person. Its last part lists what the page has to settle: a removed
budget's work, the keys used while someone had one budget, and names that
people type themselves.

Read for this:

- **Keys** (Actual's web app 26.12.0, in the image). The app makes a key for
  the budget that is open, so a key opens one budget, and a second budget
  needs a second key. A key the server is asked for directly may open several
  (`fileIds`, sync-server `src/app-api-keys.ts`).
- **SQLite** (3.51.2, in Node 26.15.1). `ALTER TABLE ... DROP COLUMN` refuses
  a column that a `CHECK` names, so taking columns out of `people` is a new
  table, the rows copied, and the old one dropped. `VACUUM` may give rows of
  a table without an `INTEGER PRIMARY KEY` other rowids
  (<https://sqlite.org/lang_vacuum.html>), so no order is kept by rowid alone.
- **The database 0.7.0 wrote** (`src/testing/released/`, made with that
  release's own code): one row a person, its one budget's Sync ID, key and
  writes in it.

## Decision

**A budget is a row of `budgets`,** keyed by the person and its Sync ID, with
its name, the Actual server its key was given for, the key sealed, its writes
and its own revision. `people` keeps who someone is, the label, whether they
are disabled, and their revision. This is migration 2: released migrations
are never changed. Each budget of 0.7.0's comes over as it was, without a
name, its sealed bytes unchanged; the file is then made again (`VACUUM`), so
that nothing of the old table is left in it.

**A budget's key is sealed to its row and its name.** The sealed text is
bound to what it was (person, server, Sync ID, writes) and, for a budget with
a name, the name too, as format 2. One without a name is bound exactly as
0.7.0 bound it, format 1, so what was sealed then opens now without being
sealed again. So a name moved to another of the person's budgets in the
file doesn't open, and a call by one name can't be sent to the other budget.
Renaming opens the key and seals it again, and a key that doesn't open isn't
renamed.

**The pool sees each budget's stamp:** its revision and a digest of what its
seal covers. A change to one budget is another stamp for it alone, so the
page asks the pool for that person again (`refresh`), which stops the work in
the budget that went or changed, waits for its workers, and keeps the others'.
Leaving, and an admin's disable or remove, stop everything (`drop`), as
before. `refresh` makes no source for someone who has none, who has nothing
to stop. Enabling someone again gives each of their budgets a new revision:
they are served anew.

**The person's page lists their budgets,** each with its name, Sync ID, what
their client can do in it, the log's id for it, and forms to rename it and,
with several, to remove it. One key form adds a budget or gives one a new
key: the budgets the pasted key opens each have a form. One of theirs gets
the key, and keeps its name, and its writes if they were on and the server
is the same, as 0023 had it. Another is added, with writes off.

**A key that opens more is kept** after a budget is added from it, for the 10
minutes and the tries a pasted key has, while it opens a budget they could
still add: so it isn't asked for twice. Once every budget it opens is
theirs, it is forgotten.

**A name is needed from the second budget on.** The first needs none, and
someone who enrolls has one budget as before, without a name. Adding a second
asks for its name, and for the first one's if it has none, in the same form,
filled in with "First budget", which the person sees and may change. Names
follow 0036: one line of up to 50 characters, no space around it, no hidden
character, unique among the person's own budgets whatever the case and the
spacing; checked before the budget is downloaded, and again where they are
kept.

**What a client is told when a second budget is added:** at its next
request, its tools take `budget`, `list_budgets` is there, and the server's
instructions say how to choose. A call that names none is refused with the
names, and opens nothing: what it did before isn't done in either budget
without being asked. The page says so beside the name. Removing down to one
takes `budget` away again; a call that still names one is refused as any
argument a tool doesn't have.

**One budget's request keys are kept too** (`keysKept` in `src/main.ts`), as
the tools of several keep theirs (`src/tools/used-keys.ts`), in the same
per-person memory. So someone who adds a budget while the server runs has
the keys they used before it: a call repeated with one of them in the new
budget is refused there. What 0036 says a restart, 10,000 keys and two
servers don't cover is still so.

**A key for another Actual server stops all of the person's budgets**
(`server-changed`), until each is given a key for the server now, or removed.
Serving the others would take one from their client's list without a word.

**An admin turns writes on and off per budget,** named in the form by the
log's id for it (`b-` and 12 characters), never its name or Sync ID, which
the admin's page doesn't show (0024). The person sees that id on their own
page, to say which. Every budget added starts with writes off, and the person
has no way to turn them on.

**The log** names a budget by that id on every line about one: added, given
a key, renamed, removed, writes on or off. Never a name.

**Backups and the sealing key** need nothing new: `enrollment backup` copies
the whole file, and a new sealing key seals every budget's key again at the
start. A backup made by 0.7.0 is updated when a server of this version
starts on it.

## To confirm

| # | choice | to change it |
| --- | --- | --- |
| 1 | **The first budget is called "First budget"** when a second is added, unless the person types another name for it in that form. | `FIRST_NAME` in `src/enrollment/views/home.ts` |
| 2 | **Names that read as instructions, and letters that look alike, are accepted.** A page's person is always one person (0023), never a group, so a name reaches that person's own client alone. | `budgetName` in `src/principals/budget-names.ts` |
| 3 | **A rename restarts that budget's work:** its key is sealed again to the new name, which is another stamp. A read under way there ends, as the old name is refused at once anyway. | `rename` in `src/enrollment/people.ts` |
| 4 | **A budget's key for another server refuses the person,** not only that budget. | `refusalOf` in `src/enrollment/list.ts` |
| 5 | **Names are kept as text in the database,** as labels and Sync IDs are: what is sealed is the key and the password. A backup says what people call their budgets. | `budgets.name` |
| 6 | **One budget's request keys are kept,** so that a key used in a budget since removed is refused in the one left. | `keysKept` in `src/main.ts` |

## Alternatives

- **The budgets in `people`, as a list in one column.** A change to one would
  rewrite all, and the seal of each would have to say its place.
- **A key per person, for all their budgets.** The app makes a key for one
  budget, so most people would have to ask the server for one by hand.
- **The name sealed with the key.** Each request reads the names to offer
  them; it would open every key at every request, where 0021 opens one as a
  worker starts.
- **The name left out of the seal.** Someone who can write to the file could
  swap two of a person's names, and a change asked of one budget would be made
  in the other.
- **`drop` for a change to one budget.** It stops the person's other budgets
  too, as 0036 says.
- **A default name from Actual's.** It is anyone's to change who shares the
  budget, and is often the same for several.

## Consequences

- Everyone enrolled with 0.7.0 is served as before, with nothing to do: one
  budget without a name, the same tools and answers.
- A server of 0.7.0 refuses the database once this version has opened it
  (`newer`). Going back is to a backup from before.
- A budget removed on the page stops at once, and its key is deleted with
  `secure_delete` on, as a person's was.
