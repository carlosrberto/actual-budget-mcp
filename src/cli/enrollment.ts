// Wires the `enrollment` command: the database its environment names, as
// the server's does, and the terminal. In a container, run it beside the
// server and both see the same variables.

import { randomBytes } from "node:crypto";
import { realpathSync } from "node:fs";
import { resolve } from "node:path";
import { OAUTH_ENV } from "../auth/oauth-mode.js";
import { serverConfigFromEnv } from "../config.js";
import { CONFIG_FILES } from "../config-files.js";
import { newSigningKey } from "../connections/signing-key.js";
import { isBesideKey } from "../enrollment/place.js";
import { ENROLL_ENV } from "../enrollment/variables.js";
import { syncStderr } from "../log/stderr.js";
import { newSealingKey } from "../storage/key-file.js";
import { runEnrollmentCommand } from "./enrollment-command.js";

export function enrollmentMain(args: readonly string[]): Promise<number> {
  const pathIn = (name: string) => {
    const path = process.env[name]?.trim();
    return path === undefined || path === "" ? undefined : resolve(path);
  };
  const keyPaths = [ENROLL_ENV.keyFile, OAUTH_ENV.signingKeyFile]
    .map(pathIn)
    .filter((path) => path !== undefined);
  return runEnrollmentCommand(args, {
    newKey: () => newSealingKey(randomBytes),
    newSigningKey,
    databasePath: pathIn(ENROLL_ENV.database),
    isBesideKey: (path) =>
      keyPaths.some((key) => isBesideKey(resolve(path), key, realpathSync)),
    backup: async (from, to) => {
      // Only now: it loads node:sqlite, which warns that it is new.
      const { backupDatabase } = await import("../storage/database.js");
      await backupDatabase(from, to);
    },
    adminLink: async (id) => {
      const config = serverConfigFromEnv(process.env, CONFIG_FILES);
      if (config.transport !== "http" || config.auth.mode !== "oauth") {
        return null;
      }
      const { enrollment, auth } = config;
      const passkeys = enrollment?.passkeys ?? null;
      if (enrollment === null || passkeys === null) return null;
      const { publicUrl, browserUrl } = auth;
      const { makeAdminLink } = await import("../enrollment/admin-link.js");
      const settings = {
        config: { ...enrollment, passkeys },
        publicUrl,
        browserUrl,
      };
      return makeAdminLink(settings, id, {
        random: randomBytes,
        now: () => new Date(),
      });
    },
    out: (text) => process.stdout.write(text),
    err: (text) => syncStderr.write(text),
  });
}
