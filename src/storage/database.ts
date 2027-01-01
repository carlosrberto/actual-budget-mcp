// The server's database: opens the file, brings its schema up to date, and
// keeps any other server away from it. Which tables it has is for whoever
// opens it to say, each layer with its own. The only module that
// imports `node:sqlite`, whose interface may still change (decision 0020):
// everyone else has the `Database` below, SQL in and plain rows out. It is
// itself loaded only when there is a database, as `node:sqlite` prints a
// warning as it loads.
//
// Checked in Node 26.15.1 (SQLite 3.51.2) with files on disk:
// - `BEGIN EXCLUSIVE` on an empty file takes its lock at once, and a second
//   one, from this process or another, fails with SQLITE_BUSY (5);
// - `readOnly` fails on a file that isn't there, where the default makes it;
// - `serialize` gives the file's own bytes, from a read-only connection too.

import {
  closeSync,
  existsSync,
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
  BesideError,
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
  /**
   * All that `work` does, or none of it when it throws. Inside another it is a
   * part of that one: what it throws has to end the other too, so it is never
   * caught there.
   */
  transaction<T>(work: () => T): T;
  /** Closes it, and lets another server have it. */
  close(): void;
}

/** `PRAGMA application_id`: "abmE". Tells our file from any other program's. */
const APPLICATION_ID = 0x61_62_6d_45;

/**
 * How long a write waits for a backup, or a backup for a write. Each holds
 * the file for a moment; a call blocks this process meanwhile.
 */
const BUSY_TIMEOUT_MS = 2000;
const BACKUP_BUSY_TIMEOUT_MS = 10_000;
/** How long a command's write waits for the server's, which are as short. */
const BESIDE_BUSY_TIMEOUT_MS = 10_000;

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

/**
 * What takes the schema from each version to the next, from an empty file on;
 * `user_version` is how many were applied. One that was released is never
 * changed.
 */
export type Migrations = readonly string[];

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
function migrate(db: DatabaseSync, migrations: Migrations): Updated | null {
  const latest = migrations.length;
  const application = pragma(db, "application_id");
  const version = pragma(db, "user_version");
  const isNew =
    application === 0 &&
    version === 0 &&
    db.prepare("SELECT 1 FROM sqlite_schema").get() === undefined;
  if (!isNew && application !== APPLICATION_ID) {
    throw new DatabaseError("not-ours");
  }
  if (version > latest) throw new DatabaseError("newer");
  if (version === latest) return null;
  inTransaction(db, () => {
    for (const change of migrations.slice(version)) db.exec(change);
    db.exec(`PRAGMA application_id = ${APPLICATION_ID}`);
    db.exec(`PRAGMA user_version = ${latest}`);
  });
  const compacted = compact(db);
  return isNew ? null : { from: version, to: latest, compacted };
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
  migrations: Migrations,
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
    const update = migrate(db, migrations);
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
    transaction: (work) =>
      db.isTransaction ? work() : inTransaction(db, work),
    close,
  };
}

/**
 * One transaction on a database that a server may be using, for a command run
 * beside it; throws a BesideError, and then nothing was written. It takes no
 * lock of a server's: what it writes, the server reads at its next request,
 * as it keeps no row in memory. It never makes a file, nor updates one: which
 * version it has is asked within the transaction, as a server may be starting.
 */
export function writeBeside<T>(
  path: string,
  migrations: Migrations,
  work: (database: Database) => T,
): T {
  // Opening it to write would make it.
  if (!existsSync(path)) throw new BesideError("missing");
  let db: DatabaseSync | undefined;
  /** What `work` threw is its own, and goes on as it is. */
  let ofWork: { readonly thrown: unknown } | undefined;
  try {
    db = new DatabaseSync(path, { timeout: BESIDE_BUSY_TIMEOUT_MS });
    db.exec("PRAGMA secure_delete = ON");
    db.exec("PRAGMA synchronous = FULL");
    const beside = db;
    return inTransaction(beside, () => {
      if (pragma(beside, "application_id") !== APPLICATION_ID) {
        throw new BesideError("not-ours");
      }
      if (pragma(beside, "user_version") !== migrations.length) {
        throw new BesideError("other-version");
      }
      try {
        return work(over(beside, () => undefined));
      } catch (thrown) {
        ofWork = { thrown };
        throw thrown;
      }
    });
  } catch (thrown) {
    if (ofWork !== undefined) throw ofWork.thrown;
    if (thrown instanceof BesideError) throw thrown;
    const { errcode } = thrown as { errcode?: unknown };
    throw new BesideError(errcode === 26 ? "not-ours" : "unusable");
  } finally {
    db?.close();
  }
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
