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
//   unknown or expired token throws with code `token-expired`.
//   `verbose: false` turns off its `console.log` / `console.debug` /
//   `console.info` output (warnings and errors still go to stderr),
//   which keeps stdout free for MCP over stdio.
// - The user token lives in an in-memory store (`persist: false`), but
//   loading a budget saves it as the budget's `userId` pref, in
//   `metadata.json` under `dataDir`. So each open uses a fresh private
//   temporary directory (mode 0700, copies.ts), removed on close, on a
//   failed open and on `dispose`, and the token is cleared from memory
//   once the budget is open.
// - `downloadBudget(syncId, { password })` lists the files the token
//   can reach (`/sync/list-user-files`, which the server filters by an
//   API key's budgets), downloads the one with that `groupId`, loads
//   it, and runs one full sync, which pulls every change made after the
//   file was uploaded (`downloadBudget$1`, `initialFullSync`). Its
//   `password` is the end-to-end encryption password.
// - Writes back, and how they are stopped (decision 0004):
//   - After a successful sync the schedule service runs, unless the
//     budget's `lastScheduleRun` pref is today, and posts a transaction
//     for every due schedule that posts automatically
//     (`advanceSchedulesAfterSync`, on the app's `sync` event). A fresh
//     copy has no such pref, so it would run on every open. A full sync
//     first emits `sync` with `type: "start"`, before any request; on
//     that event this module sets `lastScheduleRun` to today through
//     the `save-prefs` handler, which assigns the pref synchronously,
//     so the service's own check after the sync sees it.
//   - Any later sync would send the copy's local changes. None is made
//     here, the token is cleared (`subscribe-set-token`) once the open
//     is done, so a sync would be refused by the server, and close uses
//     the `close-budget` handler instead of `shutdown()`, which syncs
//     first.
//   - Loading a budget, outside `NODE_ENV=test`, may re-upload the
//     whole file if its last upload is older than a few days
//     (`possiblyUpload`). The server refuses an API key there: in
//     sync-server 26.12.0's src/app-sync.ts a key is accepted only on
//     GET list-user-files, get-user-file-info, download-user-file and
//     POST sync, user-get-key; every other route wants a session. And
//     only API keys are accepted here. (POST sync does take a key, and
//     writes what it is sent: hence the guards above.)
// - AQL `transactions`: `splits: "inline"` reads rows with
//   `is_parent = 0` (children and plain rows), `splits: "none"` rows
//   with `parent_id IS NULL` (parents and plain rows), from a view
//   without tombstoned rows.
// - `getAccounts()` maps rows to `{ id, name, offbudget, closed, ... }`
//   (booleans), tombstoned (deleted) accounts left out; its
//   `balance_current` is the bank-sync balance, not the budget's.
// - Amounts are integers in hundredths of the budget's currency unit
//   (cents), whatever the currency's decimals; nothing here converts
//   them.
// - `preferences/get` (`getSyncedPrefs`) answers the budget's synced
//   prefs, every row of its `preferences` table, as ids to strings:
//   what the app's `useSyncedPref` reads for formatting (format.ts).
// - The app's account totals (the sidebar's three, and the mobile
//   accounts page's closed one), from the app's web build
//   (packages/desktop-client/src/spreadsheet/bindings.ts, v26.12.0):
//   `allAccountBalance` filters `account.closed: false`,
//   `onBudgetAccountBalance` and `offBudgetAccountBalance` add
//   `account.offbudget`, `closedAccountBalance` is `account.closed:
//   true`; none sets `splits`, and AQL's default is "inline"
//   (`execTransactions` in dist/index.js), so they count split
//   children, where an account's balance counts the parent.

import { tmpdir } from "node:os";
import * as api from "@actual-app/api";
import { makeCopyDir, removeCopyDir } from "./copies.js";
import { ActualError, toOpenError } from "./errors.js";
import { budgetFormatFromPrefs } from "./format.js";
import type {
  Account,
  AccountTotals,
  ActualConnection,
  BudgetFormat,
  BudgetReader,
  BudgetSource,
  Transaction,
  TransactionRange,
} from "./types.js";

// The server's own check for an API key (sync-server 26.12.0,
// src/util/validate-budget-session.ts).
const API_KEY = /^actual_[A-Za-z0-9_-]{43}$/;

type Library = Awaited<ReturnType<typeof api.init>>;

/** Options for tests; a deployment passes none. */
export interface LocalSourceOptions {
  /** Where the private temporary directories are made. */
  readonly tempRoot?: string;
}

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
  options: LocalSourceOptions = {},
): BudgetSource {
  const checked = checkConnection(connection);
  if (claimed) throw new ActualError("process-claimed");
  claimed = true;
  return new LocalBudgetSource(checked, options.tempRoot ?? tmpdir());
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
  // The type allows API keys only; this is for configuration that
  // reaches here untyped.
  const credential = connection.credential as { kind?: unknown; key?: unknown };
  if (credential.kind !== "api-key") {
    throw new ActualError("invalid-connection", {
      reason:
        "Only an Actual API key is accepted: a server password opens every budget on the server, not one person's. Make an API key for this person's budget while signed in as them.",
    });
  }
  if (typeof credential.key !== "string" || !API_KEY.test(credential.key)) {
    throw new ActualError("invalid-connection", {
      reason: "The API key is malformed.",
    });
  }
  if (connection.syncId.trim() === "") {
    throw new ActualError("invalid-connection", {
      reason: "The sync id is empty.",
    });
  }
  return { ...connection, serverUrl: url.href.replace(/\/+$/, "") };
}

/** Today as Actual's `currentDay()` writes it: local time, yyyy-MM-dd. */
function today(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

class LocalBudgetSource implements BudgetSource {
  readonly #connection: ActualConnection;
  readonly #tempRoot: string;
  #busy = false;
  #disposed = false;
  /** The copy of the open in progress or open now, if any. */
  #dataDir: string | undefined;

  constructor(connection: ActualConnection, tempRoot: string) {
    this.#connection = connection;
    this.#tempRoot = tempRoot;
  }

  dispose(): void {
    this.#disposed = true;
    if (this.#dataDir !== undefined) removeCopyDir(this.#dataDir);
    this.#dataDir = undefined;
  }

  async open(): Promise<BudgetReader> {
    if (this.#disposed) throw new ActualError("closed");
    if (this.#busy) throw new ActualError("already-open");
    this.#busy = true;
    let dataDir: string | undefined;
    let library: Library | undefined;
    try {
      dataDir = makeCopyDir(this.#tempRoot);
      this.#dataDir = dataDir;
      const { serverUrl, credential, syncId, encryptionPassword } =
        this.#connection;
      library = await api.init({
        serverURL: serverUrl,
        sessionToken: credential.key,
        dataDir,
        verbose: false,
      });
      const lib = library;
      let opening = true;
      lib.on("sync", (event: { type?: unknown }) => {
        // Only during this open's download; see the header.
        if (!opening || event?.type !== "start") return;
        lib
          .send("save-prefs", { lastScheduleRun: today() })
          .catch(() => undefined);
      });
      try {
        await api.downloadBudget(
          syncId,
          encryptionPassword === undefined
            ? {}
            : { password: encryptionPassword },
        );
      } finally {
        opening = false;
      }
      await lib.send("subscribe-set-token", { token: "" });
      // Disposed during the download: the copy is gone already.
      if (this.#disposed) throw new ActualError("closed");
      return new LocalBudgetReader(lib, dataDir, () => {
        this.#dataDir = undefined;
        this.#busy = false;
      });
    } catch (thrown) {
      const error = toOpenError(thrown);
      await cleanUp(library, dataDir);
      this.#dataDir = undefined;
      this.#busy = false;
      throw error;
    }
  }
}

/** Undoes an open, finished or failed; never throws. */
async function cleanUp(
  library: Library | undefined,
  dataDir: string | undefined,
): Promise<void> {
  if (library !== undefined) {
    await library
      .send("subscribe-set-token", { token: "" })
      .catch(() => undefined);
    await library.send("close-budget").catch(() => undefined);
  }
  if (dataDir !== undefined) removeCopyDir(dataDir);
}

class LocalBudgetReader implements BudgetReader {
  readonly #library: Library;
  readonly #dataDir: string;
  readonly #onClosed: () => void;
  #closed = false;

  constructor(library: Library, dataDir: string, onClosed: () => void) {
    this.#library = library;
    this.#dataDir = dataDir;
    this.#onClosed = onClosed;
  }

  async accounts(): Promise<readonly Account[]> {
    this.#checkOpen();
    const rows = await read(() => api.getAccounts());
    const accounts: Account[] = [];
    for (const row of rows) {
      // As the app's `accountBalance`: splits "none", no date filter.
      const balance = await read(() =>
        api.aqlQuery(
          api
            .q("transactions")
            .filter({ account: row.id })
            .options({ splits: "none" })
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

  async accountTotals(): Promise<AccountTotals> {
    this.#checkOpen();
    // The app's own queries, splits left at AQL's default ("inline").
    const sum = async (filter: Record<string, unknown>) =>
      integerData(
        await read(() =>
          api.aqlQuery(
            api.q("transactions").filter(filter).calculate({ $sum: "$amount" }),
          ),
        ),
      );
    return {
      all: await sum({ "account.closed": false }),
      onBudget: await sum({
        "account.offbudget": false,
        "account.closed": false,
      }),
      offBudget: await sum({
        "account.offbudget": true,
        "account.closed": false,
      }),
      closed: await sum({ "account.closed": true }),
    };
  }

  async format(): Promise<BudgetFormat> {
    this.#checkOpen();
    const prefs = await read(() => this.#library.send("preferences/get"));
    if (typeof prefs !== "object" || prefs === null) {
      throw new ActualError("actual-error", {
        reason: "The budget's preferences did not read.",
      });
    }
    return budgetFormatFromPrefs(prefs as Record<string, unknown>);
  }

  async transactions(range: TransactionRange): Promise<readonly Transaction[]> {
    this.#checkOpen();
    if (!isDay(range.start) || !isDay(range.end)) {
      throw new ActualError("invalid-request", {
        reason: "Dates must be real days, written YYYY-MM-DD.",
      });
    }
    if (range.accountId !== undefined) {
      const { accountId } = range;
      const accounts = await read(() => api.getAccounts());
      if (!accounts.some((account) => account.id === accountId)) {
        throw new ActualError("not-found", {
          reason: "No account has that id.",
        });
      }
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
    // Not `api.shutdown()`: it syncs before closing (see the header).
    await cleanUp(this.#library, this.#dataDir);
    this.#onClosed();
  }

  #checkOpen(): void {
    if (this.#closed) throw new ActualError("closed");
  }
}

/** A real calendar day written YYYY-MM-DD (2026-02-31 is not one). */
function isDay(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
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
