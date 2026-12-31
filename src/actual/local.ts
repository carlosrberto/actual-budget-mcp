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
//   - Any later sync would send the copy's local changes. A change makes
//     some, and sends them (changes.ts). Of the reads only trying
//     automations does (rehearse-automations.ts), and nothing more is
//     asked of its copy. The token is cleared (`subscribe-set-token`) once
//     the open is done, so a sync would be refused by the server, and
//     close uses the `close-budget` handler instead of `shutdown()`,
//     which syncs first.
//   - That `save-prefs` is not awaited by the download, and writes the
//     copy's `metadata.json` (`savePrefs`, through `atomicWriteFile`: a
//     temporary file, then a rename, retried 20 times with a logged
//     error naming the path). `close-budget` sent through the API's
//     `send` doesn't wait for running handlers (`runHandler` flushes
//     them only for `name: "close-budget"`, which `lib.send` doesn't
//     pass). So this module waits for its own write after the download
//     and before removing the copy (`settle`), or it would fail against
//     a removed directory and print its path.
//   - Loading a budget, outside `NODE_ENV=test`, may re-upload the
//     whole file if its last upload is older than a few days
//     (`possiblyUpload`). The server refuses an API key there: in
//     sync-server 26.12.0's src/app-sync.ts a key is accepted only on
//     GET list-user-files, get-user-file-info, download-user-file and
//     POST sync, user-get-key; every other route wants a session. And
//     only API keys are accepted here. (POST sync does take a key, and
//     writes what it is sent: hence the guards above.)
// - AQL `transactions`: how `splits` counts them is in transactions.ts.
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
import { readAutomations } from "./automations.js";
import { readBudgetMonth, readBudgetMonths } from "./budget-months.js";
import {
  readCategoryGroups,
  readDeletedCategories,
  readDeletedCategoryGroups,
  readDeletedPayees,
  readPayees,
} from "./categories.js";
import { type BudgetChanges, changesThrough } from "./change-kinds/index.js";
import { createChanges } from "./changes.js";
import { connectionProblem, normalizedServerUrl } from "./connection.js";
import { makeCopyDir, removeCopyDir } from "./copies.js";
import { dayOf } from "./days.js";
import { deliverChange } from "./deliver-change.js";
import type { BudgetEditor, EditableSource } from "./editable.js";
import { ActualError, toOpenError } from "./errors.js";
import { budgetFormatFromPrefs } from "./format.js";
import { claimProcess } from "./process-claim.js";
import { integerData, read, readPrefs, runQuery } from "./query.js";
import { withRateLimit } from "./rate-limit.js";
import { standingOf } from "./reconcile-rules.js";
import { readAccountRows } from "./reconciliation.js";
import { rehearseAutomations } from "./rehearse-automations.js";
import { readRules } from "./rules.js";
import { readSchedules } from "./schedules.js";
import { readTransactions } from "./transactions.js";
import type {
  Account,
  AccountReconciliation,
  AccountTotals,
  ActualConnection,
  AutomationsApplying,
  AutomationsAsked,
  AutomationsRehearsed,
  BudgetFormat,
  BudgetMonth,
  BudgetReader,
  CategoryGroup,
  DeletedCategory,
  DeletedCategoryGroup,
  DeletedPayee,
  MonthAutomations,
  Payee,
  Rule,
  Schedule,
  Transaction,
  TransactionRange,
} from "./types.js";

type Library = Awaited<ReturnType<typeof api.init>>;

export interface LocalSourceOptions {
  /** Whether it may open the budget for a change: no, unless this says so. */
  readonly writes?: boolean;
  /** Where the private temporary directories are made. */
  readonly tempRoot?: string;
}

/**
 * Makes the budget source for one connection. Only one per process,
 * ever: a second call throws `process-claimed`, even after the first
 * one's reader was closed.
 */
export function createLocalBudgetSource(
  connection: ActualConnection,
  options: LocalSourceOptions = {},
): EditableSource {
  const checked = checkConnection(connection);
  claimProcess();
  return new LocalBudgetSource(
    checked,
    options.tempRoot ?? tmpdir(),
    options.writes === true,
  );
}

function checkConnection(connection: ActualConnection): ActualConnection {
  // The same checks configuration makes, again: a source may be made
  // from a connection that never went through it.
  const problem = connectionProblem(connection);
  if (problem !== null) {
    throw new ActualError("invalid-connection", { reason: problem.reason });
  }
  return {
    ...connection,
    serverUrl: normalizedServerUrl(connection.serverUrl),
  };
}

/** What an open leaves for its reader. */
interface OpenCopy {
  readonly library: Library;
  readonly dataDir: string;
  readonly writes: Set<Promise<unknown>>;
  readonly onClosed: () => void;
}

class LocalBudgetSource implements EditableSource {
  readonly #connection: ActualConnection;
  readonly #tempRoot: string;
  readonly #mayWrite: boolean;
  #busy = false;
  #disposed = false;
  /** The copy of the open in progress or open now, if any. */
  #dataDir: string | undefined;
  /** Writes into the copy this module started without awaiting: waited for before it is removed. */
  readonly #writes = new Set<Promise<unknown>>();

  constructor(
    connection: ActualConnection,
    tempRoot: string,
    mayWrite: boolean,
  ) {
    this.#connection = connection;
    this.#tempRoot = tempRoot;
    this.#mayWrite = mayWrite;
  }

  dispose(): void {
    this.#disposed = true;
    if (this.#dataDir !== undefined) removeCopyDir(this.#dataDir);
    this.#dataDir = undefined;
  }

  async open(): Promise<BudgetReader> {
    return new LocalBudgetReader(await this.#openCopy());
  }

  async openToEdit(): Promise<BudgetEditor> {
    if (!this.#mayWrite) throw new ActualError("writes-off");
    const copy = await this.#openCopy();
    const { key } = this.#connection.credential;
    return editorOver(
      new LocalBudgetReader(copy),
      createChanges(copy.library, (check) =>
        deliverChange(copy.library, key, check),
      ),
    );
  }

  async #openCopy(): Promise<OpenCopy> {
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
        this.#writes.add(
          lib
            .send("save-prefs", { lastScheduleRun: dayOf(new Date()) })
            .catch(() => undefined),
        );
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
      // The pref's write into the copy may still be under way.
      await settle(this.#writes);
      await lib.send("subscribe-set-token", { token: "" });
      // Disposed during the download: the copy is gone already.
      if (this.#disposed) throw new ActualError("closed");
      return {
        library: lib,
        dataDir,
        writes: this.#writes,
        onClosed: () => {
          this.#dataDir = undefined;
          this.#busy = false;
        },
      };
    } catch (thrown) {
      const error = await withRateLimit(
        toOpenError(thrown),
        this.#connection.serverUrl,
      );
      await cleanUp(library, dataDir, this.#writes);
      this.#dataDir = undefined;
      this.#busy = false;
      throw error;
    }
  }
}

/** Waits for every write in `writes`, then forgets them; never throws. */
async function settle(writes: Set<Promise<unknown>>): Promise<void> {
  while (writes.size > 0) {
    const waiting = [...writes];
    await Promise.allSettled(waiting);
    for (const write of waiting) writes.delete(write);
  }
}

/**
 * Undoes an open, finished or failed; never throws. The copy is removed
 * last, once nothing this module started can still write into it:
 * `close-budget` sent through the API's `send` does not wait for the
 * handlers still running, as it does when sent by name (`runHandler`
 * flushes them only when given `name: "close-budget"`, and the API's
 * `lib.send` passes no name; @actual-app/api 26.12.0, dist/index.js).
 */
async function cleanUp(
  library: Library | undefined,
  dataDir: string | undefined,
  writes: Set<Promise<unknown>>,
): Promise<void> {
  await settle(writes);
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
  readonly #writes: Set<Promise<unknown>>;
  readonly #onClosed: () => void;
  #closed = false;
  /** Something was tried in the copy: it isn't the budget any more. */
  #rehearsed = false;

  constructor(copy: OpenCopy) {
    this.#library = copy.library;
    this.#dataDir = copy.dataDir;
    this.#writes = copy.writes;
    this.#onClosed = copy.onClosed;
  }

  async accounts(): Promise<readonly Account[]> {
    this.checkOpen();
    const rows = await read(() => api.getAccounts());
    const accounts: Account[] = [];
    for (const row of rows) {
      // As the app's `accountBalance`: splits "none", no date filter.
      const balance = await read(() =>
        runQuery(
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
    this.checkOpen();
    // The app's own queries, splits left at AQL's default ("inline").
    const sum = async (filter: Record<string, unknown>) =>
      integerData(
        await read(() =>
          runQuery(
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
    this.checkOpen();
    return budgetFormatFromPrefs(await readPrefs());
  }

  async transactions(range: TransactionRange): Promise<readonly Transaction[]> {
    this.checkOpen();
    return readTransactions(range);
  }

  async categoryGroups(): Promise<readonly CategoryGroup[]> {
    this.checkOpen();
    return readCategoryGroups();
  }

  async deletedCategories(): Promise<readonly DeletedCategory[]> {
    this.checkOpen();
    return readDeletedCategories();
  }

  async deletedCategoryGroups(): Promise<readonly DeletedCategoryGroup[]> {
    this.checkOpen();
    return readDeletedCategoryGroups();
  }

  async deletedPayees(
    wanted: readonly string[],
  ): Promise<readonly DeletedPayee[]> {
    this.checkOpen();
    return readDeletedPayees(wanted);
  }

  async rules(): Promise<readonly Rule[]> {
    this.checkOpen();
    return readRules();
  }

  async payees(): Promise<readonly Payee[]> {
    this.checkOpen();
    return readPayees();
  }

  async budgetMonths(): Promise<readonly string[]> {
    this.checkOpen();
    return readBudgetMonths();
  }

  async budgetMonth(month: string): Promise<BudgetMonth> {
    this.checkOpen();
    return readBudgetMonth(month);
  }

  async schedules(through: string): Promise<readonly Schedule[]> {
    this.checkOpen();
    return readSchedules(through);
  }

  async automations(asked: AutomationsAsked): Promise<MonthAutomations> {
    this.checkOpen();
    return readAutomations(this.#library, asked, dayOf(new Date()));
  }

  async rehearseAutomations(
    asked: AutomationsApplying,
  ): Promise<AutomationsRehearsed> {
    this.checkOpen();
    this.#rehearsed = true;
    return rehearseAutomations(this.#library, asked);
  }

  async accountReconciliation(
    accountId: string,
  ): Promise<AccountReconciliation> {
    this.checkOpen();
    return standingOf(await readAccountRows(accountId));
  }

  async close(): Promise<void> {
    if (this.#closed) return;
    this.#closed = true;
    // Not `api.shutdown()`: it syncs before closing (see the header).
    await cleanUp(this.#library, this.#dataDir, this.#writes);
    this.#onClosed();
  }

  checkOpen(): void {
    if (this.#closed) throw new ActualError("closed");
    if (this.#rehearsed) {
      throw new ActualError("invalid-request", {
        reason: "Nothing is asked of a budget that automations were tried in.",
      });
    }
  }
}

/** A reader that also takes a change: only `openToEdit` makes one. */
function editorOver(
  reader: LocalBudgetReader,
  changes: BudgetChanges,
): BudgetEditor {
  return Object.assign(
    reader,
    changesThrough(async (method, asked) => {
      reader.checkOpen();
      return changes[method](asked);
    }),
  );
}
