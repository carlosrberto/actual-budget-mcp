// `enrollment new-key`, `enrollment new-signing-key`, `enrollment admin-link
// [id]` and `enrollment backup <path>`: what the server admin does by
// hand for the people who enroll themselves (decisions 0020 and 0021), for the
// tokens of its own (0054), and for its admins (0055). A plain function over
// what it is given, returning the exit code, so a test runs it without a
// process.
//
// A key or a link goes alone to stdout, once; everything said to the person
// goes to stderr. Neither is ever in a log.

import type { AdminLink } from "../enrollment/admin-link.js";
import { ENROLL_ENV } from "../enrollment/variables.js";
import {
  BackupDamagedError,
  BackupExistsError,
  BesideError,
  type BesideProblem,
} from "../storage/problems.js";
import { ConfigError } from "../variables.js";

export interface EnrollmentCommandDeps {
  readonly newKey: () => string;
  /** As its file has it, its last line ended. */
  readonly newSigningKey: () => string;
  /** The database's path, when the environment names one. */
  readonly databasePath: string | undefined;
  /** Whether a path is in the folder of the sealing key's, or the signing key's, file. */
  readonly isBesideKey: (path: string) => boolean;
  readonly backup: (from: string, to: string) => Promise<void>;
  /**
   * Makes it with the server's own settings; null when people don't sign in
   * with a passkey there. Rejects with a ConfigError or a BesideError.
   */
  readonly adminLink: (id: string | undefined) => Promise<AdminLink | null>;
  readonly out: (text: string) => void;
  readonly err: (text: string) => void;
}

export const USAGE = `Usage:
  enrollment new-key           print a new sealing key, for a line of the key file
  enrollment new-signing-key   print a new key that signs tokens, for its file
  enrollment admin-link [id]   print a link that makes the first admin, or a new
                               passkey for an admin, while the server runs
  enrollment backup <path>     copy the database to a new file, while the server runs

${ENROLL_ENV.database} names the database. admin-link needs all the
server's settings: run it where the server runs.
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
  if (action === "admin-link" && extra.length === 0 && !path?.startsWith("-")) {
    return printAdminLink(path, deps, failed);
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

const BESIDE: Readonly<Record<BesideProblem, string>> = {
  missing:
    "There is no database yet. Start the server once, which makes it, then run this again.",
  unusable:
    "The database can't be written: check that this user can write to it and to its folder, as the server's user can.",
  "not-ours": "The file there is not a database of this server's.",
  "other-version":
    "The database is of another version of this server, or is being made. Run the command of the version that is running, once it has started.",
};

async function printAdminLink(
  id: string | undefined,
  { adminLink, out, err }: EnrollmentCommandDeps,
  failed: (message: string) => number,
): Promise<number> {
  let link: AdminLink | null;
  try {
    link = await adminLink(id);
  } catch (thrown) {
    if (thrown instanceof ConfigError) return failed(thrown.message);
    if (thrown instanceof BesideError) return failed(BESIDE[thrown.problem]);
    return failed("The link could not be made.");
  }
  if (link === null) {
    return failed(
      `Users don't sign in to this server with a passkey: that takes ${ENROLL_ENV.signIn}=passkeys, or both, in the settings of the server and of this command.`,
    );
  }
  switch (link.kind) {
    case "other-key":
      return failed(
        `${ENROLL_ENV.keyFile} doesn't have the key this database is sealed with: give this command the server's own settings.`,
      );
    case "which":
      return failed(
        `There are several admins. Run it again with the id of one:\n${listOf(link.admins)}`,
      );
    case "no-such-admin":
      return failed(
        link.admins.length === 0
          ? "No admin has that id: there is none yet. Run it without an id."
          : `No admin has that id. These are the admins:\n${listOf(link.admins)}`,
      );
    case "made":
      out(`${link.address}\n`);
      err(
        link.admin === null
          ? "Open it in your browser within an hour, and create your passkey: whoever opens it first becomes the admin. It works once. If it takes up two lines here, copy both.\n"
          : `It lets ${link.admin.name} (${link.admin.id}) create a new passkey. It works once, for an hour. Their budgets and apps stay as they are. If it takes up two lines here, copy both.\n`,
      );
      return 0;
  }
}

const listOf = (
  admins: readonly { readonly id: string; readonly name: string }[],
) => admins.map(({ id, name }) => `  ${id}  ${name}`).join("\n");

function whyNot(thrown: unknown): string {
  if (thrown instanceof BackupExistsError) {
    return "There is a file at that path already; nothing was written. Name a new one.";
  }
  if (thrown instanceof BackupDamagedError) {
    return "The copy came out damaged, and was removed. The database is damaged, or a disk is failing: check both, and keep the backups made before.";
  }
  return `The backup could not be made. Check that ${ENROLL_ENV.database} is this server's database, that this user can read it, and that the folder of the backup exists and can be written to.`;
}
