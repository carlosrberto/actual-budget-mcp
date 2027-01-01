// The tables of what this layer keeps, as the database is given them
// (storage/database.ts). Which version of the database they came with is for
// the list of all its migrations to say (enrollment/migrations.ts).

/**
 * People who sign in to this server itself (decision 0055). Each row but the
 * salt has a seal of its own (storage/sealed-table.ts). What is of an account
 * goes with it: `node:sqlite` has foreign keys on unless told otherwise.
 *
 * `accounts` has no key to `people`, which has a row only for someone with a
 * budget, or someone disabled: an account without one is a normal state.
 *
 * Once released, it is never changed: another change is another migration.
 */
export const PASSKEY_TABLES = `CREATE TABLE accounts (
    person_id TEXT NOT NULL PRIMARY KEY,
    issuer TEXT NOT NULL,
    claim TEXT NOT NULL,
    identity TEXT NOT NULL,
    name TEXT NOT NULL,
    is_admin INTEGER NOT NULL CHECK (is_admin IN (0, 1)),
    handle TEXT NOT NULL UNIQUE,
    created_at INTEGER NOT NULL,
    key_id TEXT NOT NULL,
    mac BLOB NOT NULL,
    UNIQUE (issuer, claim, identity)
  ) STRICT;
  CREATE TABLE passkeys (
    id TEXT NOT NULL PRIMARY KEY,
    person_id TEXT NOT NULL REFERENCES accounts (person_id) ON DELETE CASCADE,
    public_key TEXT NOT NULL,
    rp_id TEXT NOT NULL,
    name TEXT NOT NULL,
    kept_in TEXT,
    transports TEXT NOT NULL,
    backed_up INTEGER NOT NULL CHECK (backed_up IN (0, 1)),
    counter INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    used_at INTEGER,
    key_id TEXT NOT NULL,
    mac BLOB NOT NULL
  ) STRICT;
  CREATE INDEX passkeys_of_account ON passkeys (person_id);
  CREATE TABLE recovery_codes (
    hash TEXT NOT NULL PRIMARY KEY,
    person_id TEXT NOT NULL REFERENCES accounts (person_id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    key_id TEXT NOT NULL,
    mac BLOB NOT NULL
  ) STRICT;
  CREATE INDEX recovery_codes_of_account ON recovery_codes (person_id);
  CREATE TABLE recovery_salt (
    id INTEGER NOT NULL PRIMARY KEY CHECK (id = 1),
    salt TEXT NOT NULL
  ) STRICT;
  CREATE TABLE links (
    id TEXT NOT NULL PRIMARY KEY,
    hash TEXT NOT NULL UNIQUE,
    kind TEXT NOT NULL,
    person_id TEXT REFERENCES accounts (person_id) ON DELETE CASCADE,
    name TEXT,
    made_by TEXT,
    created_at INTEGER NOT NULL,
    ends_at INTEGER NOT NULL,
    key_id TEXT NOT NULL,
    mac BLOB NOT NULL
  ) STRICT`;

/**
 * Signing in at a provider too (decision 0055). `id` is of who someone is
 * there, as every person's id is, and `person_id` is the account they open: one
 * of each for the other. Once released, never changed either.
 */
export const PROVIDER_LINK_TABLES = `CREATE TABLE provider_links (
    id TEXT NOT NULL PRIMARY KEY,
    issuer TEXT NOT NULL,
    claim TEXT NOT NULL,
    identity TEXT NOT NULL,
    person_id TEXT NOT NULL UNIQUE
      REFERENCES accounts (person_id) ON DELETE CASCADE,
    label TEXT NOT NULL,
    is_admin_there INTEGER NOT NULL CHECK (is_admin_there IN (0, 1)),
    linked_at INTEGER NOT NULL,
    key_id TEXT NOT NULL,
    mac BLOB NOT NULL,
    UNIQUE (issuer, claim, identity)
  ) STRICT;
  CREATE TABLE admissions (
    person_id TEXT NOT NULL PRIMARY KEY
      REFERENCES accounts (person_id) ON DELETE CASCADE,
    is_allowed INTEGER NOT NULL CHECK (is_allowed IN (0, 1)),
    was_turned_off INTEGER NOT NULL CHECK (was_turned_off IN (0, 1)),
    heard_at INTEGER NOT NULL,
    key_id TEXT NOT NULL,
    mac BLOB NOT NULL
  ) STRICT`;
