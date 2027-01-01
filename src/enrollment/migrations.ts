// What the database of enrolled people has in it, version by version: this
// layer's own tables, and where those of the connected apps and of passkeys
// come in. Each
// layer says what its tables are; only the order is said here, as the file
// has one version for all of them.

import { CONNECTION_TABLES } from "../connections/tables.js";
import { PASSKEY_TABLES, PROVIDER_LINK_TABLES } from "../passkeys/tables.js";
import type { Migrations } from "../storage/database.js";

/**
 * A row without a key is only ever that of someone disabled, who took it away
 * (decision 0024). Released in 0.7.0.
 */
const PEOPLE = `CREATE TABLE people (
    id TEXT NOT NULL PRIMARY KEY,
    issuer TEXT NOT NULL,
    claim TEXT NOT NULL,
    identity TEXT NOT NULL,
    label TEXT NOT NULL,
    server_url TEXT NOT NULL,
    sync_id TEXT,
    key_id TEXT,
    sealed BLOB,
    writes INTEGER NOT NULL CHECK (writes IN (0, 1)),
    disabled INTEGER NOT NULL CHECK (disabled IN (0, 1)),
    revision INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    changed_at TEXT NOT NULL,
    UNIQUE (issuer, claim, identity),
    CHECK ((sync_id IS NULL) = (key_id IS NULL)),
    CHECK ((sync_id IS NULL) = (sealed IS NULL)),
    CHECK (sealed IS NOT NULL OR (disabled = 1 AND writes = 0))
  ) STRICT`;

/**
 * Several budgets for one person (decision 0042): each budget is a row of
 * `budgets`, with its own key, writes and name, and `people` keeps who the
 * person is. A person's one budget comes over as it was, without a name, and
 * its sealed key as it was sealed, which still opens. A person without budgets
 * is only ever someone disabled, who took them away. SQLite can't drop columns
 * that a CHECK names, hence the new table; with `secure_delete` on, the old
 * one's pages are zeroed as it goes.
 */
const BUDGETS = `CREATE TABLE budgets (
    person_id TEXT NOT NULL,
    sync_id TEXT NOT NULL,
    name TEXT,
    server_url TEXT NOT NULL,
    key_id TEXT NOT NULL,
    sealed BLOB NOT NULL,
    writes INTEGER NOT NULL CHECK (writes IN (0, 1)),
    revision INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    changed_at TEXT NOT NULL,
    PRIMARY KEY (person_id, sync_id)
  ) STRICT;
  INSERT INTO budgets (person_id, sync_id, name, server_url, key_id, sealed,
      writes, revision, created_at, changed_at)
    SELECT id, sync_id, NULL, server_url, key_id, sealed,
      writes, revision, created_at, changed_at
    FROM people WHERE sync_id IS NOT NULL;
  CREATE TABLE people_2 (
    id TEXT NOT NULL PRIMARY KEY,
    issuer TEXT NOT NULL,
    claim TEXT NOT NULL,
    identity TEXT NOT NULL,
    label TEXT NOT NULL,
    disabled INTEGER NOT NULL CHECK (disabled IN (0, 1)),
    revision INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    changed_at TEXT NOT NULL,
    UNIQUE (issuer, claim, identity)
  ) STRICT;
  INSERT INTO people_2 (id, issuer, claim, identity, label, disabled,
      revision, created_at, changed_at)
    SELECT id, issuer, claim, identity, label, disabled,
      revision, created_at, changed_at
    FROM people;
  DROP TABLE people;
  ALTER TABLE people_2 RENAME TO people`;

/**
 * What takes the schema from each version to the next; `user_version` is how
 * many were applied. One that was released is never changed, nor moved: a new
 * one goes last.
 */
export const MIGRATIONS: Migrations = [
  PEOPLE,
  BUDGETS,
  CONNECTION_TABLES,
  PASSKEY_TABLES,
  PROVIDER_LINK_TABLES,
];
