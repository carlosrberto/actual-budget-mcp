// The changes to a budget: checked against the copy (write-rules.ts),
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
//   for. `learnCategories` left out, it learns no rule either; with
//   `runTransfers: false` it touches no other row.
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
import { ActualError } from "./errors.js";
import { read, rowsData } from "./query.js";
import { readTransaction } from "./transactions.js";
import type {
  BudgetChanges,
  CategoryChange,
  NewTransaction,
  Transaction,
  Written,
} from "./types.js";
import {
  type BudgetParts,
  checkCategoryChange,
  checkNewTransaction,
} from "./write-rules.js";

type Library = Awaited<ReturnType<typeof api.init>>;

async function readParts(): Promise<BudgetParts> {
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

/** A repeat finds the first one; the same key for another transaction doesn't. */
function checkRepeat(found: Transaction, asked: NewTransaction): void {
  if (
    found.accountId !== asked.accountId ||
    found.date !== asked.date ||
    found.amount !== asked.amount
  ) {
    throw new ActualError("invalid-request", {
      reason:
        "That request key was used for a transaction with another account, day or amount: a new transaction needs a new key.",
    });
  }
}

/**
 * The changes over an open copy. `deliver` sends what was made in it, and
 * resolves only once Actual's server has it (deliver-change.ts).
 */
export function createChanges(
  library: Library,
  deliver: () => Promise<void>,
): BudgetChanges {
  let used = false;

  /** Makes one change, sends it, and reads the row back. */
  const change = async (
    id: string,
    make: () => Promise<unknown>,
  ): Promise<Written> => {
    if (used) {
      throw new ActualError("invalid-request", {
        reason: "An open budget takes one change.",
      });
    }
    used = true;
    await read(make);
    await deliver();
    const stored = await readTransaction(id);
    // Sent and accepted, and gone again: deleted by someone meanwhile.
    if (stored === null) throw new ActualError("write-unconfirmed");
    return { transaction: stored.transaction, changed: true };
  };

  return {
    async createTransaction(asked) {
      const stored = await readTransaction(asked.id);
      if (stored !== null) {
        checkRepeat(stored.transaction, asked);
        return { transaction: stored.transaction, changed: false };
      }
      if (await wasDeleted(asked.id)) {
        throw new ActualError("invalid-request", {
          reason:
            "The transaction made with that request key was deleted since: a new transaction needs a new key.",
        });
      }
      checkNewTransaction(asked, await readParts());
      return change(asked.id, async () => {
        const { payee } = asked;
        const payeeId =
          payee !== null && "newName" in payee
            ? await library.send("payee-create", { name: payee.newName })
            : payee?.id;
        await library.send("transactions-batch-update", {
          added: [
            {
              id: asked.id,
              account: asked.accountId,
              date: asked.date,
              amount: asked.amount,
              cleared: asked.cleared,
              ...(payeeId === undefined ? {} : { payee: payeeId }),
              ...(asked.categoryId === null
                ? {}
                : { category: asked.categoryId }),
              ...(asked.notes === null ? {} : { notes: asked.notes }),
            },
          ],
          runTransfers: false,
        });
      });
    },

    async setCategory(asked: CategoryChange) {
      const stored = await readTransaction(asked.transactionId);
      if (stored === null) {
        throw new ActualError("not-found", {
          reason: "No transaction has that id.",
        });
      }
      const { transaction, isSplit } = stored;
      // Already so: a repeat, whatever it says it replaces.
      if (!isSplit && transaction.categoryId === asked.to) {
        return { transaction, changed: false };
      }
      checkCategoryChange(stored, asked, await readParts());
      return change(transaction.id, () =>
        library.send("transactions-batch-update", {
          // Its types leave null out; it is how none is stored
          // (`convertInputType`), and what the app sends.
          updated: [{ id: transaction.id, category: asked.to as string }],
          runTransfers: false,
        }),
      );
    },
  };
}
