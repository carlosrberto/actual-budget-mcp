// The changes to a budget: checked against the copy (write-rules.ts, and
// edit-rules.ts for one of a transaction that is there),
// made in it, sent, and read back. One change per open: a change that
// failed half-way stays in the copy, so nothing may be sent after it.
//
// Read in @actual-app/api 26.12.0 (loot-core's
// src/server/transactions/, in dist/index.js), and relied on here:
//
// - `transactions-batch-update` (`batchUpdateTransactions`) stores rows
//   as given: `added` with the id they bring, `updated` with the given
//   fields alone. Unlike `api.addTransactions`, it runs none of the
//   person's rules, which could change the category or the amount asked
//   for; the schedule they name is found apart (schedule-link.ts).
//   `learnCategories` left out, it learns no rule either; with
//   `runTransfers: false` it touches no other row. `deleted` marks the
//   row, and the parts of a split.
// - A row's id is what a repeat is found by, not `imported_id`: a file
//   imported later, whose rows have ids of their own, skips rows with an
//   `imported_id` when it looks for the ones already there
//   (`matchTransactions`, strict id checking), and would add the same
//   payment again.
// - A deleted row keeps its id, marked `tombstone`, and stays deleted
//   when written again; a query sees it only `withDead()`.
// - `payee-create` (`insertPayee`) adds the payee and its row in
//   `payee_mapping`, with an id of its own.

import * as api from "@actual-app/api";
import { readCategoryGroups, readPayees } from "./categories.js";
import { checkRemoval, checkUpdate, pending } from "./edit-rules.js";
import { ActualError } from "./errors.js";
import {
  linkedTo,
  type NewRow,
  payingRows,
  rowsOfTransaction,
  rowsOfTransfer,
} from "./new-rows.js";
import { read, rowsData } from "./query.js";
import {
  findSchedule,
  readScheduleOf,
  whyNotChecked,
} from "./schedule-link.js";
import {
  readParts as readSplitParts,
  readTransaction,
} from "./transactions.js";
import { checkNewTransfer, checkTransferRepeat } from "./transfer-rules.js";
import type {
  BudgetChanges,
  CategoryChange,
  Linked,
  NewTransaction,
  ScheduleNotChecked,
  Written,
} from "./types.js";
import {
  type BudgetParts,
  checkCategoryChange,
  checkNewTransaction,
  checkRepeat,
  deletedKey,
  type StoredRow,
  usedKey,
} from "./write-rules.js";

type Library = Awaited<ReturnType<typeof api.init>>;

async function readBudget(): Promise<BudgetParts> {
  const accounts = await read(() => api.getAccounts());
  const groups = await readCategoryGroups();
  return {
    accounts: accounts.map((account) => ({
      id: account.id,
      offBudget: account.offbudget === true,
      closed: account.closed === true,
    })),
    categoryIds: new Set(
      groups.flatMap((group) => group.categories.map(({ id }) => id)),
    ),
    payees: await readPayees(),
  };
}

/** Whether a row with that id was there and was deleted. */
async function wasDeleted(id: string): Promise<boolean> {
  const rows = rowsData(
    await read(() =>
      api.aqlQuery(
        api
          .q("transactions")
          .filter({ id })
          .withDead()
          .select(["id", "tombstone"])
          .options({ splits: "all" }),
      ),
    ),
  );
  return rows.some((row) => row.tombstone === true);
}

async function readBoth(ids: readonly [string, string]) {
  const [one, other] = ids;
  return [await readTransaction(one), await readTransaction(other)] as const;
}

/**
 * The changes over an open copy. `deliver` sends what was made in it, and
 * resolves only once Actual's server has it (deliver-change.ts); an
 * `ActualError` of it other than `write-unconfirmed` means nothing was sent.
 */
export function createChanges(
  library: Library,
  deliver: () => Promise<void>,
): BudgetChanges {
  let used = false;

  /** Makes one change, and sends it. */
  const commit = async (make: () => Promise<unknown>): Promise<void> => {
    if (used) {
      throw new ActualError("invalid-request", {
        reason: "An open budget takes one change.",
      });
    }
    used = true;
    await read(make);
    // `deliver` says itself when nothing was sent; anything it didn't
    // foresee may have come after.
    await deliver().catch((thrown) => {
      throw thrown instanceof ActualError
        ? thrown
        : new ActualError("write-unconfirmed");
    });
  };

  /** Changes a row, and reads it back. */
  const change = async (
    id: string,
    make: () => Promise<unknown>,
  ): Promise<Written> => {
    await commit(make);
    // Saved. A read that fails, or finds it gone (deleted by someone
    // meanwhile), must not look as if nothing had happened.
    const stored = await readTransaction(id).catch(() => null);
    if (stored === null) throw new ActualError("write-unconfirmed");
    return { transaction: stored.transaction, changed: true };
  };

  /** Reads what a sent change left: a failure then is no failure of it. */
  const readBack = <T>(use: () => Promise<T>): Promise<T> =>
    use().catch(() => {
      throw new ActualError("write-unconfirmed");
    });

  /** The id of a payee, made first if it is a new one. */
  const payeeIdOf = async (
    payee: NewTransaction["payee"],
  ): Promise<string | null> =>
    payee !== null && "newName" in payee
      ? await library.send("payee-create", { name: payee.newName })
      : (payee?.id ?? null);

  /**
   * Adds the rows, linked to the schedule they pay. Resolves to why it
   * couldn't be looked for, if so.
   */
  const add = async (
    rows: readonly NewRow[],
  ): Promise<ScheduleNotChecked | null> => {
    const { scheduleId, notChecked } = await findSchedule(
      library,
      payingRows(rows),
      readPayees,
    );
    await library.send("transactions-batch-update", {
      added: linkedTo(scheduleId, rows),
      runTransfers: false,
    });
    return notChecked;
  };

  /**
   * What a repeat says of the schedule: the one stored. With none, whether
   * it could be looked for, as the answer that said so may have been lost;
   * one found only now isn't linked. `rowsOf` gives the rows as first added.
   */
  const linkOf = async (
    id: string,
    rowsOf: () => Promise<readonly NewRow[]>,
  ): Promise<Linked> => {
    const schedule = await readScheduleOf(id);
    if (schedule !== null) return { schedule, scheduleNotChecked: null };
    // The rules run in this copy: nothing may be sent from it after.
    used = true;
    const rows = payingRows(await rowsOf());
    const scheduleNotChecked = await whyNotChecked(library, rows, readPayees);
    return { schedule, scheduleNotChecked };
  };

  const existing = (stored: StoredRow | null): StoredRow => {
    if (stored !== null) return stored;
    throw new ActualError("not-found", {
      reason: "No transaction has that id.",
    });
  };

  return {
    async createTransaction(asked) {
      const stored = await readTransaction(asked.id);
      if (stored !== null) {
        const parts = await readSplitParts(asked.id);
        checkRepeat(stored.transaction, asked, await readPayees(), parts);
        return {
          transaction: stored.transaction,
          parts,
          changed: false,
          ...(await linkOf(asked.id, async () =>
            rowsOfTransaction(asked, stored.transaction.payeeId),
          )),
        };
      }
      if (await wasDeleted(asked.id)) throw deletedKey();
      checkNewTransaction(asked, await readBudget());
      let scheduleNotChecked: ScheduleNotChecked | null = null;
      const written = await change(asked.id, async () => {
        const payeeId = await payeeIdOf(asked.payee);
        scheduleNotChecked = await add(rowsOfTransaction(asked, payeeId));
      });
      const schedule = await readBack(() => readScheduleOf(asked.id));
      const parts =
        asked.parts === undefined
          ? []
          : await readBack(() => readSplitParts(asked.id));
      if (parts.length !== (asked.parts?.length ?? 0)) {
        throw new ActualError("write-unconfirmed");
      }
      return { ...written, parts, schedule, scheduleNotChecked };
    },

    async createTransfer(asked) {
      const ids = [asked.fromId, asked.toId] as const;
      const [from, to] = await readBoth(ids);
      if (from !== null && to !== null) {
        checkTransferRepeat(from.transaction, to.transaction, asked);
        return {
          from: from.transaction,
          to: to.transaction,
          changed: false,
          ...(await linkOf(asked.fromId, async () =>
            rowsOfTransfer(asked, await readBudget()),
          )),
        };
      }
      if ((await wasDeleted(asked.fromId)) || (await wasDeleted(asked.toId))) {
        throw deletedKey();
      }
      // One side alone, and the other never there: not what a request makes.
      if (from !== null || to !== null) throw usedKey();
      const budget = await readBudget();
      checkNewTransfer(asked, budget);
      let scheduleNotChecked: ScheduleNotChecked | null = null;
      await commit(async () => {
        scheduleNotChecked = await add(rowsOfTransfer(asked, budget));
      });
      const [left, entered] = await readBack(() => readBoth(ids));
      if (left === null || entered === null) {
        throw new ActualError("write-unconfirmed");
      }
      return {
        from: left.transaction,
        to: entered.transaction,
        changed: true,
        schedule: await readBack(() => readScheduleOf(asked.fromId)),
        scheduleNotChecked,
      };
    },

    async setCategory(asked: CategoryChange) {
      const stored = existing(await readTransaction(asked.transactionId));
      const { transaction, isSplit } = stored;
      // Already so: a repeat, whatever it says it replaces.
      if (!isSplit && transaction.categoryId === asked.to) {
        return { transaction, changed: false };
      }
      checkCategoryChange(stored, asked, await readBudget());
      return change(transaction.id, () =>
        library.send("transactions-batch-update", {
          // Its types leave null out; it is how none is stored
          // (`convertInputType`), and what the app sends.
          updated: [{ id: transaction.id, category: asked.to as string }],
          runTransfers: false,
        }),
      );
    },

    async updateTransaction(asked) {
      const stored = existing(await readTransaction(asked.transactionId));
      const previous = stored.transaction;
      const to = pending(previous, asked.to, await readPayees());
      // Already so: a repeat, whatever it says the transaction is.
      if (Object.keys(to).length === 0) {
        return { transaction: previous, changed: false, previous };
      }
      checkUpdate(stored, { ...asked, to }, await readBudget());
      const { accountId, payee, ...fields } = to;
      const written = await change(previous.id, async () => {
        const row = {
          id: previous.id,
          ...fields,
          ...(accountId === undefined ? {} : { account: accountId }),
          ...(payee === undefined ? {} : { payee: await payeeIdOf(payee) }),
        };
        await library.send("transactions-batch-update", {
          // As in `setCategory`: null is how none is stored.
          updated: [row as { id: string }],
          runTransfers: false,
        });
      });
      return { ...written, previous };
    },

    async deleteTransaction(asked) {
      const { transactionId: id } = asked;
      const there = await readTransaction(id);
      // Deleted already: a repeat, or someone else did it.
      if (there === null && (await wasDeleted(id))) return { previous: null };
      const stored = existing(there);
      checkRemoval(stored, asked, await readBudget());
      await commit(() =>
        library.send("transactions-batch-update", {
          deleted: [{ id }],
          runTransfers: false,
        }),
      );
      // Gone from the copy the server confirmed: only null says so.
      const left = await readTransaction(id).catch(() => undefined);
      if (left !== null) throw new ActualError("write-unconfirmed");
      return { previous: stored.transaction };
    },
  };
}
