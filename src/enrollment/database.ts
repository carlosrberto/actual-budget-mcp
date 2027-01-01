// The database of enrolled people: opens the file, brings its schema up to
// date, and keeps any other server away from it. The only module that
// imports `node:sqlite`, whose interface may still change (decision 0020):
// everyone else has the `Database` below, SQL in and plain rows out. It is
// itself loaded only when the page is on, as `node:sqlite` prints a warning
// as it loads.
//
// Checked in Node 26.15.1 (SQLite 3.51.2) with files on disk:
// - `BEGIN EXCLUSIVE` on an empty file takes its lock at once, and a second
//   one, from this process or another, fails with SQLITE_BUSY (5);
// - `readOnly` fails on a file that isn't there, where the default makes it;
// - `serialize` gives the file's own bytes, from a read-only connection too.

import {
  closeSync,
  openSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  BackupDamagedError,
  BackupExistsError,
  DatabaseError,
} from "./problems.js";

/** A value of a column, as SQLite keeps it. */
export type Value = string | number | null | Uint8Array;
export type Values = Readonly<Record<string, Value>>;

/** Every call may throw, when the file can't be read or written. */
export interface Database {
  /** The first row, or undefined. */
  get(sql: string, values?: Values): Values | undefined;
  all(sql: string, values?: Values): readonly Values[];
  /** Changes rows; how many. */
  run(sql: string, values?: Values): number;
  /** All that `work` does, or none of it when it throws. Not inside another. */
  transaction<T>(work: () => T): T;
  /** Closes it, and lets another server have it. */
  close(): void;
}

/** `PRAGMA application_id`: "abmE". Tells our file from any other program's. */
const APPLICATION_ID = 0x61_62_6d_45;

/**
 * What takes the schema from each version to the next; `user_version` is
 * how many were applied. One that was released is never changed.
 *
 * 1. `people`: a row without a key is only ever that of someone disabled,
 *    who took it away (decision 0024). Released in 0.7.0.
 * 2. Several budgets for one person (decision 0042): each budget is a row of
 *    `budgets`, with its own key, writes and name, and `people` keeps who
 *    the person is. A person's one budget comes over as it was, without a
 *    name, and its sealed key as it was sealed, which still opens. A person
 *    without budgets is only ever someone disabled, who took them away.
 *    SQLite can't drop columns that a CHECK names, hence the new table;
 *    with `secure_delete` on, the old one's pages are zeroed as it goes.
 * 3. The apps people connected, with the server's own tokens (decision
 *    0054). Each row has a seal of its own (row-seal.ts). A connection's
 *    refresh tokens, kept as hashes, go with it: `node:sqlite` has foreign
 *    keys on unless told otherwise. A person's connections have no such key,
 *    as someone of the principals file has no row here.
 */
export const MIGRATIONS: readonly string[] = [
  `CREATE TABLE people (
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
  ) STRICT`,
  `CREATE TABLE budgets (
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
  ALTER TABLE people_2 RENAME TO people`,
  `CREATE TABLE connections (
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
  ) STRICT`,
];

/** The schema this version of the server writes. */
export const SCHEMA_VERSION = MIGRATIONS.length;

/**
 * How long a write waits for a backup, or a backup for a write. Each holds
 * the file for a moment; a call blocks this process meanwhile.
 */
const BUSY_TIMEOUT_MS = 2000;
const BACKUP_BUSY_TIMEOUT_MS = 10_000;

const codeOf = (thrown: unknown) => (thrown as NodeJS.ErrnoException)?.code;

/** Makes the file, only its owner's to read, unless it is there. */
function ensureFile(path: string): void {
  closeSync(openSync(path, "a", 0o600));
}

/**
 * The one name of a file reached by several, so that two servers can't
 * each lock a name of their own.
 */
function realPathOf(path: string): string {
  try {
    return realpathSync(path);
  } catch (thrown) {
    if (codeOf(thrown) !== "ENOENT") throw thrown;
    return join(realpathSync(dirname(path)), basename(path));
  }
}

/**
 * Holds `<path>.lock`, an empty SQLite file, for as long as this process
 * lives or until it is closed. The system frees it however a process ends.
 * The file is never removed: another server may be about to lock it.
 */
function lock(path: string): DatabaseSync {
  const held = openLockFile(`${path}.lock`);
  try {
    held.exec("BEGIN EXCLUSIVE");
    return held;
  } catch {
    held.close();
    throw new DatabaseError("in-use");
  }
}

/**
 * Only SQLite may open a lock file that exists: closing any other handle on
 * it, in the process that holds the lock, frees the lock ("How To Corrupt
 * An SQLite Database File", section 2.2).
 */
function openLockFile(file: string): DatabaseSync {
  try {
    closeSync(openSync(file, "wx", 0o600));
  } catch (thrown) {
    if (codeOf(thrown) !== "EEXIST") throw thrown;
  }
  return new DatabaseSync(file, { timeout: 0 });
}

function pragma(db: DatabaseSync, name: string): number {
  return Number(db.prepare(`PRAGMA ${name}`).get()?.[name]);
}

function inTransaction<T>(db: DatabaseSync, work: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = work();
    db.exec("COMMIT");
    return result;
  } catch (thrown) {
    if (db.isTransaction) db.exec("ROLLBACK");
    throw thrown;
  }
}

/** What a start did to a database an older version made. */
export interface Updated {
  /** The versions of its format, before and now. */
  readonly from: number;
  readonly to: number;
  /** Whether the pages it no longer uses were given back. */
  readonly compacted: boolean;
}

/**
 * Refuses a file that isn't ours or is newer, and updates an older one;
 * what it did to one that had rows, or null.
 */
function migrate(db: DatabaseSync): Updated | null {
  const application = pragma(db, "application_id");
  const version = pragma(db, "user_version");
  const isNew =
    application === 0 &&
    version === 0 &&
    db.prepare("SELECT 1 FROM sqlite_schema").get() === undefined;
  if (!isNew && application !== APPLICATION_ID) {
    throw new DatabaseError("not-ours");
  }
  if (version > SCHEMA_VERSION) throw new DatabaseError("newer");
  if (version === SCHEMA_VERSION) return null;
  inTransaction(db, () => {
    for (const change of MIGRATIONS.slice(version)) db.exec(change);
    db.exec(`PRAGMA application_id = ${APPLICATION_ID}`);
    db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
  });
  const compacted = compact(db);
  return isNew ? null : { from: version, to: SCHEMA_VERSION, compacted };
}

/**
 * A table that a migration replaced leaves its pages free, zeroed as
 * `secure_delete` is on, in a new file as in an old one: VACUUM gives them
 * back, so that the file is as small as the rows it has. It needs room for
 * a copy of the file, and the file is whole and updated without it, so one
 * that fails is only said. Exported for its test.
 */
export function compact(db: DatabaseSync): boolean {
  try {
    db.exec("VACUUM");
    return true;
  } catch {
    return false;
  }
}

/**
 * Opens the database, made if it isn't there; throws a DatabaseError.
 * `updated` hears of a file an older version made, once it is updated.
 */
export function openDatabase(
  path: string,
  updated: (update: Updated) => void = () => undefined,
): Database {
  const open: DatabaseSync[] = [];
  const close = () => {
    // The lock last.
    for (const db of open.splice(0).reverse()) db.close();
  };
  try {
    const real = realPathOf(path);
    open.push(lock(real));
    ensureFile(real);
    const db = new DatabaseSync(real, { timeout: BUSY_TIMEOUT_MS });
    open.push(db);
    // At rest there is one file, and nothing of a removed row in it.
    db.exec("PRAGMA journal_mode = DELETE");
    db.exec("PRAGMA secure_delete = ON");
    db.exec("PRAGMA synchronous = FULL");
    const update = migrate(db);
    if (update !== null) updated(update);
    return over(db, close);
  } catch (thrown) {
    close();
    if (thrown instanceof DatabaseError) throw thrown;
    // SQLITE_NOTADB: not a database at all.
    const { errcode } = thrown as { errcode?: unknown };
    throw new DatabaseError(errcode === 26 ? "not-ours" : "unusable");
  }
}

function over(db: DatabaseSync, close: () => void): Database {
  return {
    get: (sql, values = {}) =>
      db.prepare(sql).get({ ...values }) as Values | undefined,
    all: (sql, values = {}) => db.prepare(sql).all({ ...values }) as Values[],
    run: (sql, values = {}) =>
      Number(db.prepare(sql).run({ ...values }).changes),
    transaction: (work) => inTransaction(db, work),
    close,
  };
}

/** The whole database as it is at one moment, while a server may use it. */
function snapshot(path: string): Uint8Array {
  const db = new DatabaseSync(path, {
    readOnly: true,
    timeout: BACKUP_BUSY_TIMEOUT_MS,
  });
  try {
    // A read transaction: waits for a write under way, and keeps the next
    // one waiting until all of it is read.
    db.exec("BEGIN");
    if (pragma(db, "application_id") !== APPLICATION_ID) {
      throw new DatabaseError("not-ours");
    }
    return db.serialize();
  } finally {
    db.close();
  }
}

/**
 * Whether a copy reads as a whole database. `serialize` gives a page it
 * couldn't read as zeros, and doesn't say so (SQLite 3.51.2, memdb.c).
 */
function isWhole(path: string): boolean {
  let db: DatabaseSync | undefined;
  try {
    db = new DatabaseSync(path, { readOnly: true });
    const found = db.prepare("PRAGMA integrity_check").all();
    return found.length === 1 && found[0]?.integrity_check === "ok";
  } catch {
    // Too damaged to be checked.
    return false;
  } finally {
    db?.close();
  }
}

type WriteFile = (file: number, bytes: Uint8Array) => void;

/**
 * Copies the database to a new file that only its owner can read. In
 * memory first, so that a slow disk there never keeps the server waiting;
 * then read back, as one that is damaged is no backup.
 */
export async function backupDatabase(
  from: string,
  to: string,
  write: WriteFile = (file, bytes) =>
    writeFileSync(file, bytes, { flush: true }),
): Promise<void> {
  const bytes = snapshot(from);
  let file: number;
  try {
    file = openSync(to, "wx", 0o600);
  } catch (thrown) {
    throw codeOf(thrown) === "EEXIST" ? new BackupExistsError() : thrown;
  }
  try {
    try {
      write(file, bytes);
    } finally {
      closeSync(file);
    }
    if (!isWhole(to)) throw new BackupDamagedError();
  } catch (thrown) {
    rmSync(to, { force: true });
    throw thrown;
  }
}
