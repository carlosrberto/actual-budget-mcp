// Reading an account to see where it stands against its bank, or to
// reconcile it.
//
// Read in @actual-app/api 26.12.0 (dist/index.js), and relied on here:
// - `getAccounts` leaves `last_reconciled` out (`accountModel.toExternal`);
//   AQL's `accounts` table has it: milliseconds as text, or null. A query
//   sees no deleted account.
// - AQL `transactions`: `splits: "none"` gives plain rows and wholes, as
//   the app's cleared balance reads them; a part is a row with `is_child`.
//   Neither has deleted rows.

import * as api from "@actual-app/api";
import { ActualError } from "./errors.js";
import {
  idOrNull,
  integerOf,
  type Row,
  read,
  rowsData,
  runQuery,
} from "./query.js";
import {
  type AccountRows,
  instantOf,
  type MarkedRow,
} from "./reconcile-rules.js";

const FIELDS = [
  "id",
  "account",
  "date",
  "amount",
  "parent_id",
  "cleared",
  "reconciled",
];

const toMarked = (row: Row): MarkedRow => ({
  id: String(row.id),
  accountId: String(row.account),
  date: String(row.date),
  amount: integerOf(row.amount, "An amount was not an integer."),
  parentId: idOrNull(row.parent_id),
  cleared: row.cleared === true,
  reconciled: row.reconciled === true,
});

async function readMarked(
  filter: Row,
  splits: "none" | "all",
): Promise<readonly MarkedRow[]> {
  const answer = await read(() =>
    runQuery(
      api.q("transactions").filter(filter).select(FIELDS).options({ splits }),
    ),
  );
  return rowsData(answer).map(toMarked);
}

/** An account's transactions, without their parts: all that its standing takes. */
export async function readAccountRows(accountId: string): Promise<AccountRows> {
  const [account] = rowsData(
    await read(() =>
      runQuery(
        api
          .q("accounts")
          .filter({ id: accountId })
          .select(["id", "last_reconciled"]),
      ),
    ),
  );
  if (account === undefined) {
    throw new ActualError("not-found", { reason: "No account has that id." });
  }
  return {
    wholes: await readMarked({ account: accountId }, "none"),
    lastReconciled: instantOf(account.last_reconciled),
  };
}

/**
 * The parts of every split of the budget: one is found by its whole, and one
 * stored with another account than its whole's must be seen to be refused.
 */
export function readSplitParts(): Promise<readonly MarkedRow[]> {
  return readMarked({ is_child: true }, "all");
}
