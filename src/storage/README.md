# storage

What the server keeps, and the seals on it: what
[connections](../connections/README.md), [passkeys](../passkeys/README.md) and
[enrollment](../enrollment/README.md) are built on. Knows none of them, nor whose
the tables are, which a lint rule keeps so. The rule doesn't see a type written
as `import("…").Name`: import it at the top, as everywhere here.

```mermaid
flowchart LR
    E["enrollment"] --> C["connections"]
    E --> S["storage"]
    E --> P["passkeys"]
    P --> S
    C --> S
```

- `database.ts`: opens the SQLite file, updates its schema, and holds the
  lock that keeps any other server away
  ([decision 0020](../../docs/decisions/0020-enrolled-people-in-node-sqlite.md)).
  The only module that imports `node:sqlite`, which a lint rule keeps so, and
  itself loaded only when there is a database. It is given the list of
  migrations: each layer says what its own tables are, and
  `../enrollment/migrations.ts`, which sees them all, in which order they came.
  A file only says how many it has had, so the server always opens it with that
  whole list; a part of it is for a test, on a file of its own.
  `writeBeside` is one transaction for a command run beside a server.
  `backupDatabase` copies the file while a server uses it, in memory before to
  disk.
- `problems.ts`: what can be wrong with it, for whoever mustn't load it.
- `key-file.ts`: the sealing keys, one a line, each known by its id
  ([decision 0021](../../docs/decisions/0021-keys-at-rest-are-sealed.md)).
- `row-seal.ts`: a mark on a row with nothing to hide that lets someone in, so
  that whoever can write to the file can't add or change one
  ([decision 0054](../../docs/decisions/0054-the-server-gives-apps-its-own-tokens.md)).
- `sealed-table.ts`: a table whose every column is in that mark, read and
  written from one list of columns.
- `text-seal.ts`: a text that a browser keeps for this server in a cookie.

The seal on an Actual credential is enrollment's (`../enrollment/seal.ts`): it
knows what a person's budget is.
