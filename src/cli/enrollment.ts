// Wires the `enrollment` command: the database its environment names, as
// the server's does, and the terminal. In a container, run it beside the
// server and both see the same variables.

import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { newSealingKey } from "../enrollment/key-file.js";
import { ENROLL_ENV } from "../enrollment/variables.js";
import { syncStderr } from "../log/stderr.js";
import { runEnrollmentCommand } from "./enrollment-command.js";

export function enrollmentMain(args: readonly string[]): Promise<number> {
  const path = process.env[ENROLL_ENV.database]?.trim();
  return runEnrollmentCommand(args, {
    newKey: () => newSealingKey(randomBytes),
    databasePath: path === undefined || path === "" ? undefined : resolve(path),
    backup: async (from, to) => {
      // Only now: it loads node:sqlite, which warns that it is new.
      const { backupDatabase } = await import("../enrollment/database.js");
      await backupDatabase(from, to);
    },
    out: (text) => process.stdout.write(text),
    err: (text) => syncStderr.write(text),
  });
}
