// The in-process budget source: the only module that calls
// @actual-app/api. Pinned to 26.12.0, paired with the
// actualbudget/actual-server 26.12.0 image (see README.md here).
//
// What was read in @actual-app/api 26.12.0 (dist/index.js and @types),
// and is relied on below:
//
// - `init(config)` keeps everything in module-level state: one server,
//   one user token, one open budget per process. With `sessionToken`
//   it sets the token, then calls the server's `/account/validate`; an
//   unknown or expired token throws with code `token-expired`. With
//   `password` it posts `/account/login` and throws with the server's
//   reason (`invalid-password`, ...). `verbose: false` turns off its
//   `console.log` / `console.debug` output (warnings and errors still
//   go to stderr), which keeps stdout free for MCP over stdio.
// - The user token lives in an in-memory store (`persist: false`); it
//   is never written to `dataDir`. The budget itself is: `dataDir` gets
//   a copy of the budget's SQLite file, so each open uses a fresh
//   private temporary directory, removed on close.
// - `shutdown()` syncs, closes the budget, and signs out only if `init`
//   signed in with a password; an API key stays valid.
// - `downloadBudget(syncId, { password })` lists the files the token
//   can reach (`/sync/list-user-files`, which the server filters by an
//   API key's budgets), downloads the one with that `groupId` and loads
//   it. Its `password` is the end-to-end encryption password.
// - AQL `transactions` defaults to `splits: "inline"`: rows with
//   `is_parent = 0` from a view without tombstoned rows, so split
//   children are returned and parents are not.
// - `getAccounts()` maps rows to `{ id, name, offbudget, closed, ... }`
//   (booleans); its `balance_current` is the bank-sync balance, not the
//   budget's, so balances are summed here instead.
// - Amounts are integers in the budget's minor unit (cents); nothing
//   here converts them.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as api from "@actual-app/api";
import { ActualError, toOpenError } from "./errors.js";
import type {
  Account,
  ActualConnection,
  BudgetReader,
  BudgetSource,
  Transaction,
  TransactionRange,
} from "./types.js";

// The server's own check for an API key (sync-server 26.12.0,
// src/util/validate-budget-session.ts).
const API_KEY = /^actual_[A-Za-z0-9_-]{43}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Whether a source was already made in this process. Actual's library
 * keeps its state per process, so a process serves one connection for
 * its whole life: a second person's credential would share that state.
 */
let claimed = false;

/**
 * Makes the budget source for one connection. Only one per process,
 * ever: a second call throws `process-claimed`, even after the first
 * one's reader was closed.
 */
export function createLocalBudgetSource(
  connection: ActualConnection,
): BudgetSource {
  const checked = checkConnection(connection);
  if (claimed) throw new ActualError("process-claimed");
  claimed = true;
  return new LocalBudgetSource(checked);
}

function checkConnection(connection: ActualConnection): ActualConnection {
  let url: URL;
  try {
    url = new URL(connection.serverUrl);
  } catch {
    throw new ActualError("invalid-connection", {
      reason: "The server URL does not parse.",
    });
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new ActualError("invalid-connection", {
      reason: "The server URL must be http or https.",
    });
  }
  if (url.username !== "" || url.password !== "") {
    throw new ActualError("invalid-connection", {
      reason: "The server URL must not carry a user or password.",
    });
  }
  if (url.search !== "" || url.hash !== "") {
    throw new ActualError("invalid-connection", {
      reason: "The server URL must not have a query or fragment.",
    });
  }
  const { credential } = connection;
  if (
    credential.kind === "api-key"
      ? !API_KEY.test(credential.key)
      : credential.password === ""
  ) {
    throw new ActualError("invalid-connection", {
      reason: "The credential is malformed.",
    });
  }
  if (connection.syncId.trim() === "") {
    throw new ActualError("invalid-connection", {
      reason: "The sync id is empty.",
    });
  }
  return { ...connection, serverUrl: url.href.replace(/\/+$/, "") };
}

class LocalBudgetSource implements BudgetSource {
  readonly #connection: ActualConnection;
  #busy = false;

  constructor(connection: ActualConnection) {
    this.#connection = connection;
  }

  async open(): Promise<BudgetReader> {
    if (this.#busy) throw new ActualError("already-open");
    this.#busy = true;
    const dataDir = await mkdtemp(join(tmpdir(), "actual-budget-mcp-"));
    let initialized = false;
    try {
      const { serverUrl, credential, syncId, encryptionPassword } =
        this.#connection;
      await api.init(
        credential.kind === "api-key"
          ? {
              serverURL: serverUrl,
              sessionToken: credential.key,
              dataDir,
              verbose: false,
            }
          : {
              serverURL: serverUrl,
              password: credential.password,
              dataDir,
              verbose: false,
            },
      );
      initialized = true;
      await api.downloadBudget(
        syncId,
        encryptionPassword === undefined
          ? {}
          : { password: encryptionPassword },
      );
      return new LocalBudgetReader(dataDir, () => {
        this.#busy = false;
      });
    } catch (thrown) {
      if (initialized) await api.shutdown().catch(() => undefined);
      await rm(dataDir, { recursive: true, force: true });
      this.#busy = false;
      throw toOpenError(thrown);
    }
  }
}

class LocalBudgetReader implements BudgetReader {
  readonly #dataDir: string;
  readonly #onClosed: () => void;
  #closed = false;

  constructor(dataDir: string, onClosed: () => void) {
    this.#dataDir = dataDir;
    this.#onClosed = onClosed;
  }

  async accounts(): Promise<readonly Account[]> {
    this.#checkOpen();
    const rows = await read(() => api.getAccounts());
    const accounts: Account[] = [];
    for (const row of rows) {
      const balance = await read(() =>
        api.aqlQuery(
          api
            .q("transactions")
            .filter({ account: row.id })
            .calculate({ $sum: "$amount" }),
        ),
      );
      accounts.push({
        id: row.id,
        name: row.name,
        offBudget: row.offbudget === true,
        closed: row.closed === true,
        balance: integerData(balance),
      });
    }
    return accounts;
  }

  async transactions(range: TransactionRange): Promise<readonly Transaction[]> {
    this.#checkOpen();
    if (!DAY.test(range.start) || !DAY.test(range.end)) {
      throw new ActualError("invalid-request", {
        reason: "Dates must be YYYY-MM-DD.",
      });
    }
    // `$and` of two conditions: a `{ $gte, $lte }` pair on one field
    // loses its upper bound in AQL (the plan's rule for every tool).
    const conditions: Record<string, unknown>[] = [
      { date: { $gte: range.start } },
      { date: { $lte: range.end } },
    ];
    if (range.accountId !== undefined)
      conditions.push({ account: range.accountId });
    const result = await read(() =>
      api.aqlQuery(
        api
          .q("transactions")
          .filter({ $and: conditions })
          .select([
            "id",
            "account",
            "date",
            "amount",
            "payee",
            "category",
            "notes",
            "transfer_id",
            "parent_id",
            "cleared",
            "reconciled",
            "starting_balance_flag",
          ])
          .options({ splits: "inline" }),
      ),
    );
    return rowsData(result).map(toTransaction);
  }

  async close(): Promise<void> {
    if (this.#closed) return;
    this.#closed = true;
    try {
      await api.shutdown();
    } finally {
      await rm(this.#dataDir, { recursive: true, force: true });
      this.#onClosed();
    }
  }

  #checkOpen(): void {
    if (this.#closed) throw new ActualError("closed");
  }
}

/** Runs a read; anything Actual throws becomes a fixed-message error. */
async function read<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (thrown) {
    throw toOpenError(thrown);
  }
}

function dataOf(result: unknown): unknown {
  if (typeof result !== "object" || result === null || !("data" in result)) {
    throw new ActualError("actual-error", {
      reason: "A query returned no data.",
    });
  }
  return result.data;
}

function integerData(result: unknown): number {
  const data = dataOf(result);
  // An account with no transactions sums to null.
  if (data === null) return 0;
  if (typeof data !== "number" || !Number.isSafeInteger(data)) {
    throw new ActualError("actual-error", {
      reason: "A sum was not an integer.",
    });
  }
  return data;
}

function rowsData(result: unknown): Record<string, unknown>[] {
  const data = dataOf(result);
  if (!Array.isArray(data)) {
    throw new ActualError("actual-error", {
      reason: "A query returned no rows.",
    });
  }
  return data as Record<string, unknown>[];
}

function toTransaction(row: Record<string, unknown>): Transaction {
  const amount = row.amount;
  if (typeof amount !== "number" || !Number.isSafeInteger(amount)) {
    throw new ActualError("actual-error", {
      reason: "An amount was not an integer.",
    });
  }
  return {
    id: String(row.id),
    accountId: String(row.account),
    date: String(row.date),
    amount,
    payeeId: idOrNull(row.payee),
    categoryId: idOrNull(row.category),
    notes: typeof row.notes === "string" ? row.notes : null,
    transferId: idOrNull(row.transfer_id),
    parentId: idOrNull(row.parent_id),
    cleared: row.cleared === true,
    reconciled: row.reconciled === true,
    startingBalance: row.starting_balance_flag === true,
  };
}

function idOrNull(value: unknown): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}
