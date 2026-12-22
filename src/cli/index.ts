// Wires the `token` command: the files its environment names, as the
// server's does, and the terminal. In a container, run it beside the
// server and both see the same variables.

import { resolve } from "node:path";
import { TOKENS_ENV } from "../auth/tokens-mode.js";
import { principalsFromEnv } from "../config.js";
import { CONFIG_FILES } from "../config-files.js";
import { syncStderr } from "../log/stderr.js";
import { lockedFile } from "./locked-file.js";
import { runTokenCommand } from "./token-command.js";

export function tokenMain(args: readonly string[]): number {
  const path = process.env[TOKENS_ENV.tokensFile]?.trim();
  if (path === undefined || path === "") {
    syncStderr.write(
      `${TOKENS_ENV.tokensFile} is not set: set it to the tokens file's path, which \`token create\` makes if there is none.\n`,
    );
    return 1;
  }
  return runTokenCommand(args, {
    tokensFile: lockedFile(resolve(path)),
    principalIds: () =>
      principalsFromEnv(process.env, {
        ...CONFIG_FILES,
        // Only the ids matter here: the secret files may be readable, or
        // even there, only where the server runs.
        isFile: () => true,
      }).principals.map((principal) => principal.id),
    now: () => new Date(),
    out: (text) => process.stdout.write(text),
    err: (text) => syncStderr.write(text),
  });
}
