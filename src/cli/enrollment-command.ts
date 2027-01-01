// `enrollment new-key`, `enrollment new-signing-key` and `enrollment backup
// <path>`: what whoever runs the server does by hand for the people who
// enroll themselves (decisions 0020 and 0021), and for the tokens of its own
// (0054). A plain function over what it is given, returning the exit code,
// so a test runs it without a process.
//
// A key goes alone to stdout, once, so it can be put in a file;
// everything said to the person goes to stderr.

import {
  BackupDamagedError,
  BackupExistsError,
} from "../enrollment/problems.js";
import { ENROLL_ENV } from "../enrollment/variables.js";

export interface EnrollmentCommandDeps {
  readonly newKey: () => string;
  /** As its file has it, its last line ended. */
  readonly newSigningKey: () => string;
  /** The database's path, when the environment names one. */
  readonly databasePath: string | undefined;
  /** Whether a path is in the folder of the sealing key's, or the signing key's, file. */
  readonly isBesideKey: (path: string) => boolean;
  readonly backup: (from: string, to: string) => Promise<void>;
  readonly out: (text: string) => void;
  readonly err: (text: string) => void;
}

export const USAGE = `Usage:
  enrollment new-key           print a new sealing key, for a line of the key file
  enrollment new-signing-key   print a new key that signs tokens, for its file
  enrollment backup <path>     copy the database to a new file, while the server runs

${ENROLL_ENV.database} names the database.
`;

/** Runs `enrollment <args>`; resolves with the exit code. */
export async function runEnrollmentCommand(
  args: readonly string[],
  deps: EnrollmentCommandDeps,
): Promise<number> {
  const failed = (message: string) => {
    deps.err(`${message.trimEnd()}\n`);
    return 1;
  };
  const [action, path, ...extra] = args;
  if (action === "new-key" && path === undefined) {
    deps.out(`${deps.newKey()}\n`);
    deps.err(
      "Keep it in a file that only the server can read, and a copy of it apart from the database's backups: without it no stored key can be opened.\n",
    );
    return 0;
  }
  if (action === "new-signing-key" && path === undefined) {
    deps.out(deps.newSigningKey());
    deps.err(
      "Keep it in a file that only the server can read, apart from the database and its backups: whoever has it and a copy of the database can make tokens. If it is lost, make another: each app renews with it by itself.\n",
    );
    return 0;
  }
  // An option, which there are none of, isn't taken for a path.
  if (
    action !== "backup" ||
    path === undefined ||
    path === "" ||
    path.startsWith("-") ||
    extra.length > 0
  ) {
    return failed(USAGE);
  }
  if (deps.databasePath === undefined) {
    return failed(
      `${ENROLL_ENV.database} is not set: set it to the database's path, as the server has it.`,
    );
  }
  if (deps.isBesideKey(path)) {
    return failed(
      "That is in the folder of the sealing key or the signing key, where one copy would take both; nothing was written. Name a path somewhere else.",
    );
  }
  try {
    await deps.backup(deps.databasePath, path);
  } catch (thrown) {
    // Not the error's own text, which may have a path.
    return failed(whyNot(thrown));
  }
  deps.err(
    "Backed up. The keys in it are sealed: keep the sealing key too, somewhere else.\n",
  );
  return 0;
}

function whyNot(thrown: unknown): string {
  if (thrown instanceof BackupExistsError) {
    return "There is a file at that path already; nothing was written. Name a new one.";
  }
  if (thrown instanceof BackupDamagedError) {
    return "The copy came out damaged, and was removed. The database is damaged, or a disk is failing: check both, and keep the backups made before.";
  }
  return `The backup could not be made. Check that ${ENROLL_ENV.database} is this server's database, that this user can read it, and that the folder of the backup exists and can be written to.`;
}
