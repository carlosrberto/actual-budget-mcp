// The tables of what this layer keeps, as the database is given them
// (storage/database.ts). Which version of the database they came with is for
// the list of all its migrations to say (enrollment/migrations.ts).

/**
 * The apps people connected, with the server's own tokens (decision 0054).
 * Each row has a seal of its own (storage/row-seal.ts). A connection's
 * refresh tokens, kept as hashes, go with it: `node:sqlite` has foreign keys
 * on unless told otherwise. A person's connections have no such key, as
 * someone of the principals file has no row in `people`.
 *
 * Once released, it is never changed: another change is another migration.
 */
export const CONNECTION_TABLES = `CREATE TABLE connections (
    id TEXT NOT NULL PRIMARY KEY,
    person_id TEXT NOT NULL,
    identity TEXT NOT NULL,
    app_id TEXT NOT NULL,
    app_name TEXT NOT NULL,
    return_host TEXT NOT NULL,
    resource TEXT NOT NULL,
    began_at INTEGER NOT NULL,
    key_id TEXT NOT NULL,
    mac BLOB NOT NULL
  ) STRICT;
  CREATE INDEX connections_of_person ON connections (person_id);
  CREATE TABLE refresh_tokens (
    hash TEXT NOT NULL PRIMARY KEY,
    connection_id TEXT NOT NULL REFERENCES connections (id) ON DELETE CASCADE,
    issued_at INTEGER NOT NULL,
    replaces TEXT,
    replaced_at INTEGER,
    spent INTEGER NOT NULL CHECK (spent IN (0, 1)),
    key_id TEXT NOT NULL,
    mac BLOB NOT NULL
  ) STRICT;
  CREATE INDEX refresh_tokens_of_connection ON refresh_tokens (connection_id);
  CREATE TABLE apps (
    id TEXT NOT NULL PRIMARY KEY,
    name TEXT NOT NULL,
    return_address TEXT NOT NULL,
    secret_hash TEXT,
    added_by TEXT NOT NULL,
    added_at INTEGER NOT NULL,
    key_id TEXT NOT NULL,
    mac BLOB NOT NULL
  ) STRICT;
  CREATE TABLE app_documents (
    id TEXT NOT NULL PRIMARY KEY,
    name TEXT NOT NULL,
    return_addresses TEXT NOT NULL,
    read_at INTEGER NOT NULL,
    key_id TEXT NOT NULL,
    mac BLOB NOT NULL
  ) STRICT`;
