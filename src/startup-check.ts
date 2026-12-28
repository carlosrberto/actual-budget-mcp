// The check at start: open each of the person's budgets once and close it,
// before serving, so a wrong URL, key, sync id or encryption password
// stops the server with a message that says which variable to look at,
// instead of failing every tool call later. An MCP client shows a
// server that exits at start as failed to connect, and keeps its
// stderr in its logs (docs/clients/claude-code.md).
//
// The adapter's errors know nothing of environment variables; the
// hints here are where an error code meets the configuration.

import { ActualError, type ActualErrorCode } from "./actual/errors.js";
import type { BudgetSource } from "./actual/types.js";
import { type ConfigForm, ENV } from "./config.js";

export interface CheckFailure {
  /** An adapter error code (`timeout` included). */
  readonly code: ActualErrorCode;
  /** The adapter's fixed message, then what to check. No value from the configuration. */
  readonly message: string;
  /** Which of the budgets given, by its place in the list. */
  readonly index: number;
}

/** What to check, per failure, in one configuration form. */
export type Hints = Readonly<Partial<Record<CheckFailure["code"], string>>>;

const RATE_LIMITED = `The URL and the key are not the problem: wait, then start again. Actual's server allows 500 requests a minute from one address, and every open takes a few.`;
const ACTUAL_VERSION =
  "This server is tested with Actual 26.12.0; check the Actual server's version (Settings, General, About).";
const WORKER_FAILED =
  "The process that reads the budget stopped unexpectedly: start again, and if it keeps happening, it is a bug in this server.";

/** What to check, per failure, naming the variable: the one-person form. */
export const HINTS: Hints = {
  "auth-failed": `Check ${ENV.apiKey}: it may be mistyped, revoked, or made on another Actual server. API keys need Actual server 26.12 or later, and changing the server password deletes every key on it.`,
  "budget-not-found": `Check ${ENV.syncId}: it is the budget's Sync ID (Settings, Advanced), not its Budget ID, and the API key must have been made for this budget.`,
  "encryption-failed": `This budget has end-to-end encryption: set ${ENV.encryptionPassword} to its encryption password, the one Actual asks for when opening it on a new device.`,
  "network-failure": `Check ${ENV.serverUrl}, and that the server is running and reachable from this machine.`,
  "rate-limited": `${ENV.serverUrl} and the key are not the problem: wait, then start again. Actual's server allows 500 requests a minute from one address, and every open takes a few.`,
  "actual-error": ACTUAL_VERSION,
  "worker-failed": WORKER_FAILED,
  timeout: `Check ${ENV.serverUrl}, and that the server is running and reachable from this machine; for a large budget on a slow link, raise ${ENV.startTimeout}.`,
};

/** The same, for the principals file: its fields, in the served principal's entry. */
export const FILE_HINTS: Hints = {
  "auth-failed": `Check the key in the apiKeyFile of ${ENV.principal}'s entry in ${ENV.principalsFile}: it may be mistyped, revoked, or made on another Actual server. API keys need Actual server 26.12 or later, and changing the server password deletes every key on it.`,
  "budget-not-found": `Check the syncId of ${ENV.principal}'s entry in ${ENV.principalsFile}: it is the budget's Sync ID (Settings, Advanced), not its Budget ID, and the API key must have been made for this budget.`,
  "encryption-failed": `This budget has end-to-end encryption: set encryptionPasswordFile in ${ENV.principal}'s entry in ${ENV.principalsFile} to a file holding its encryption password.`,
  "invalid-connection": `Check the file named by apiKeyFile in ${ENV.principal}'s entry in ${ENV.principalsFile}: it must hold the API key alone.`,
  "credential-unreadable": `Check that the files named by apiKeyFile and encryptionPasswordFile in ${ENV.principal}'s entry in ${ENV.principalsFile} exist and that this server's user can read them.`,
  "network-failure": `Check the serverUrl of ${ENV.principal}'s entry in ${ENV.principalsFile}, and that the server is running and reachable from this machine.`,
  "rate-limited": RATE_LIMITED,
  "actual-error": ACTUAL_VERSION,
  "worker-failed": WORKER_FAILED,
  timeout: `Check the serverUrl of ${ENV.principal}'s entry in ${ENV.principalsFile}, and that the server is running and reachable from this machine; for a large budget on a slow link, raise ${ENV.startTimeout}.`,
};

export function hintsFor(form: ConfigForm): Hints {
  return form === "principals file" ? FILE_HINTS : HINTS;
}

function timeoutMessage(timeoutMs: number, hints: Hints): string {
  const opened = `The budget did not open within ${Math.round(timeoutMs / 1000)} seconds.`;
  return hints.timeout === undefined ? opened : `${opened} ${hints.timeout}`;
}

/** The failure for what the open threw. */
export function checkFailureOf(
  thrown: unknown,
  hints: Hints = HINTS,
): Omit<CheckFailure, "index"> {
  if (!(thrown instanceof ActualError)) {
    return {
      code: "actual-error",
      message: "Opening the budget failed for an unknown reason.",
    };
  }
  const hint = hints[thrown.code];
  return {
    code: thrown.code,
    message: hint === undefined ? thrown.message : `${thrown.message} ${hint}`,
  };
}

/**
 * Opens each budget and closes it, one after another. Resolves with null
 * when all of them opened, or with why the first that didn't; never rejects.
 * `timeoutMs` is for all of them together: a client waits for the start as
 * long as it does, however many there are. On a timeout the open may still
 * be running: the caller is about to exit and disposes the sources.
 */
export async function checkBudgets(
  sources: readonly BudgetSource[],
  timeoutMs: number,
  hints: Hints = HINTS,
): Promise<CheckFailure | null> {
  /** Which entry of the file's list it is, when there is a list. */
  const inList = (index: number, message: string) =>
    sources.length === 1
      ? message
      : `${message} It is budgets[${index}] in the entry.`;
  let index = 0;
  // Never rejects, so nothing is left unhandled if the timeout wins.
  const opened = (async (): Promise<CheckFailure | null> => {
    try {
      for (const source of sources) {
        const reader = await source.open();
        await reader.close();
        index += 1;
      }
      return null;
    } catch (thrown) {
      const { code, message } = checkFailureOf(thrown, hints);
      return { code, message: inList(index, message), index };
    }
  })();
  let timer: NodeJS.Timeout | undefined;
  const timedOut = new Promise<CheckFailure>((resolve) => {
    timer = setTimeout(
      () =>
        resolve({
          code: "timeout",
          message: inList(index, timeoutMessage(timeoutMs, hints)),
          index,
        }),
      timeoutMs,
    );
  });
  try {
    return await Promise.race([opened, timedOut]);
  } finally {
    clearTimeout(timer);
  }
}
