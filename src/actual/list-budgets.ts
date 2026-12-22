// Which budgets an API key opens, asked of Actual's server with no budget
// chosen yet: for the page where someone enrolls, to pick from.
//
// Read in @actual-app/api 26.12.0 (dist/index.js) and in the server's
// 26.12.0 (src/app-sync.ts, src/app-api-keys.ts):
//
// - `init` with a `sessionToken` throws `token-expired` for a key the
//   server doesn't know, a revoked one among them, and `network-failure`
//   when it can't be reached.
// - The handler `get-remote-files` (`listRemoteFiles`) answers null when
//   the list can't be had. `api.getBudgets()` makes an empty list of that
//   null, and "it failed" is not "no budgets": so the handler is asked.
// - The server lists the key's budgets alone, the deleted ones among them
//   (`deleted: 1`). One whose sync was reset and not uploaded again has no
//   `groupId`: neither can be opened by a sync id.
// - `encryptKeyId` is set for a budget with end-to-end encryption. Its name
//   is not encrypted.
//
// Nothing is written: no budget is opened, and the library's directory,
// private as a copy's is, goes at the end.

import { tmpdir } from "node:os";
import * as api from "@actual-app/api";
import { keyConnectionProblem, normalizedServerUrl } from "./connection.js";
import { makeCopyDir, removeCopyDir } from "./copies.js";
import { ActualError, toOpenError } from "./errors.js";
import { claimProcess } from "./process-claim.js";
import { withRateLimit } from "./rate-limit.js";
import type { BudgetList, KeyConnection, ListedBudget } from "./types.js";

/** Asks for one key, in a process that does nothing else, as local.ts's. */
export function createBudgetList(
  connection: KeyConnection,
  options: { readonly tempRoot?: string } = {},
): BudgetList {
  const problem = keyConnectionProblem(connection);
  if (problem !== null) {
    throw new ActualError("invalid-connection", { reason: problem.reason });
  }
  claimProcess();
  const serverUrl = normalizedServerUrl(connection.serverUrl);
  let dataDir: string | undefined;
  const dispose = () => {
    if (dataDir !== undefined) removeCopyDir(dataDir);
    dataDir = undefined;
  };
  return {
    async list() {
      try {
        dataDir = makeCopyDir(options.tempRoot ?? tmpdir());
        const library = await api.init({
          serverURL: serverUrl,
          sessionToken: connection.credential.key,
          dataDir,
          verbose: false,
        });
        const files: unknown = await library.send("get-remote-files");
        await library.send("subscribe-set-token", { token: "" });
        if (!Array.isArray(files)) throw new ActualError("network-failure");
        return files.flatMap(listedBudgetOf);
      } catch (thrown) {
        throw await withRateLimit(toOpenError(thrown), serverUrl);
      } finally {
        dispose();
      }
    },
    dispose,
  };
}

/** A file of the server's list as a budget to pick, or nothing. */
export function listedBudgetOf(file: unknown): readonly ListedBudget[] {
  if (typeof file !== "object" || file === null) return [];
  const { deleted, groupId, name, encryptKeyId } = file as Record<
    string,
    unknown
  >;
  if (deleted === 1 || deleted === true) return [];
  if (typeof groupId !== "string" || groupId === "") return [];
  return [
    {
      syncId: groupId,
      name: typeof name === "string" ? name : "",
      encrypted: typeof encryptKeyId === "string" && encryptKeyId !== "",
    },
  ];
}
