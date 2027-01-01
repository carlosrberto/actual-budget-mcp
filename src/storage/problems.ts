// What can be wrong with the database, apart from the module that opens
// it: whoever only has to tell one problem from another doesn't load
// `node:sqlite` for it.

export type DatabaseProblem =
  /** Its folder isn't there, or it can't be opened or made. */
  | "unusable"
  /** Another server has it. */
  | "in-use"
  /** The file is something else. */
  | "not-ours"
  /** A newer version of this server made it. */
  | "newer";

/** Why a database can't be used; never says its path. */
export class DatabaseError extends Error {
  override readonly name = "DatabaseError";
  constructor(readonly problem: DatabaseProblem) {
    super(`The database can't be used: ${problem}.`);
  }
}

export type BesideProblem =
  /** No server has made it yet. */
  | "missing"
  /** It can't be opened or written, or a server kept it too long. */
  | "unusable"
  /** The file is something else. */
  | "not-ours"
  /** Another version of this server made it, or none has finished making it. */
  | "other-version";

/** Why a command can't write beside a server; never says the path. */
export class BesideError extends Error {
  override readonly name = "BesideError";
  constructor(readonly problem: BesideProblem) {
    super(`The database can't be written beside the server: ${problem}.`);
  }
}

/** The backup didn't come out whole: it was removed. */
export class BackupDamagedError extends Error {
  override readonly name = "BackupDamagedError";
}

/** The backup's path is taken: nothing was written. */
export class BackupExistsError extends Error {
  override readonly name = "BackupExistsError";
}
