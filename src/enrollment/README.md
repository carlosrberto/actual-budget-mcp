# enrollment

The people who enroll themselves, and the page they do it on
([the plan](../../docs/plans/self-service.md)). Knows people and pages,
nothing of MCP. Each module takes its clock, random bytes and log as
arguments.

- `database.ts`: opens the SQLite file, updates its schema, and holds the
  lock that keeps any other server away
  ([decision 0020](../../docs/decisions/0020-enrolled-people-in-node-sqlite.md)).
  The only module that imports `node:sqlite`, which a lint rule keeps so,
  and itself loaded only when the page is on. `backupDatabase` copies the
  file while a server uses it. `problems.ts` has what can be wrong with it,
  for whoever mustn't load it.
- `people.ts`: the rows: find, enroll, change, remove. Gives plain data,
  the credential still sealed. Every change is a transaction and one
  revision more; one that touches what is sealed opens the row first, and
  isn't made when it doesn't open.
- `seal.ts`: a credential sealed to its row, and opened
  ([decision 0021](../../docs/decisions/0021-keys-at-rest-are-sealed.md)).
- `key-file.ts`: the sealing keys, one a line, each known by its id.
- `variables.ts`: the names of the page's environment variables.
