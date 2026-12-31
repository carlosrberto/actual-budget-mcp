// The budget's transactions: a split as its children or, when asked, as
// its parent, never as both.
//
// Read in @actual-app/api 26.12.0 (loot-core's src/server/aql/, in
// dist/index.js), and relied on here:
//
// - AQL `transactions`: `splits: "inline"` reads rows with
//   `is_parent = 0` (children and plain rows), `splits: "none"` rows
//   with `parent_id IS NULL` (parents and plain rows), from a view
//   without tombstoned rows (`execTransactionsBasic`,
//   `v_transactions_internal_alive`).
// - With no order asked, rows come newest first, as the app lists them:
//   date, then starting balances last, then `sort_order`, then id
//   (`customizeQuery`). The order is total, so a page cut from it is
//   the same on each read of the same budget.
// - A path through a reference (`category.id`, `payee.transfer_acct`)
//   joins the row it names, left out if it was deleted, as the app's
//   reports read it (`makeQuery.ts` in its web build): a deleted
//   category reads as none.
// - A child has notes and an amount of its own, not its parent's
//   (`makeChild`), and the children may not add up to the parent
//   (`recalculateSplit`), so the parent's are read apart.
// - Of a split, the whole is what is linked to a schedule (`makeChild`
//   leaves it out of a part). A schedule's name is read apart: the
//   `schedules` view a path would join reads each one's rule.

import * as api from "@actual-app/api";
import { readCategoryGroups } from "./categories.js";
import { isDay } from "./days.js";
import { ActualError } from "./errors.js";
import {
  idOrNull,
  integerOf,
  type Row,
  read,
  rowsData,
  runQuery,
} from "./query.js";
import { readScheduleRefs } from "./schedules.js";
import type { ScheduleRef, Transaction, TransactionRange } from "./types.js";
import type { StoredRow } from "./write-rules.js";

const FIELDS = [
  "id",
  "account",
  "date",
  "amount",
  { payee: "payee.id" },
  { category: "category.id" },
  "notes",
  "transfer_id",
  { transfer_account: "payee.transfer_acct" },
  "parent_id",
  "cleared",
  "reconciled",
  "starting_balance_flag",
  "schedule",
];

type SchedulesById = ReadonlyMap<unknown, ScheduleRef>;

/** The schedules these rows name, those deleted since left out. */
async function schedulesOf(
  rows: Iterable<{ readonly schedule?: unknown }>,
): Promise<SchedulesById> {
  if ([...rows].every(({ schedule }) => idOrNull(schedule) === null)) {
    return new Map();
  }
  return new Map((await readScheduleRefs()).map((ref) => [ref.id, ref]));
}

export async function readTransactions(
  range: TransactionRange,
): Promise<readonly Transaction[]> {
  const { start, end, accountId, categoryId, whole } = range;
  for (const day of [start, end]) {
    if (day !== undefined && !isDay(day)) {
      throw new ActualError("invalid-request", {
        reason: "Dates must be real days, written YYYY-MM-DD.",
      });
    }
  }
  if (accountId !== undefined) {
    const accounts = await read(() => api.getAccounts());
    if (!accounts.some((account) => account.id === accountId)) {
      throw new ActualError("not-found", { reason: "No account has that id." });
    }
  }
  if (categoryId !== undefined) {
    const groups = await readCategoryGroups();
    if (!groups.some((g) => g.categories.some((c) => c.id === categoryId))) {
      throw new ActualError("not-found", {
        reason: "No category has that id.",
      });
    }
  }
  // `$and` of two conditions: a `{ $gte, $lte }` pair on one field
  // loses its upper bound in AQL (the plan's rule for every tool).
  const conditions: Row[] = [
    ...(start === undefined ? [] : [{ date: { $gte: start } }]),
    ...(end === undefined ? [] : [{ date: { $lte: end } }]),
    ...(accountId === undefined ? [] : [{ account: accountId }]),
  ];
  const query = api.q("transactions").filter({ $and: conditions });
  // Not in `query`: a split's parent, read below, has no category (the
  // view gives null for `isParent = 1`).
  const ofCategory =
    categoryId === undefined ? query : query.filter({ category: categoryId });
  const rows = rowsData(
    await read(() =>
      runQuery(
        ofCategory
          // `is_parent` only says something of a whole.
          .select(whole === true ? [...FIELDS, "is_parent"] : FIELDS)
          .options({ splits: whole === true ? "none" : "inline" }),
      ),
    ),
  );
  const wholes = new Map<unknown, Row>();
  if (rows.some((row) => idOrNull(row.parent_id) !== null)) {
    const parents = await read(() =>
      runQuery(
        query
          .filter({ is_parent: true })
          .select(["id", "notes", "amount", "schedule"])
          .options({ splits: "none" }),
      ),
    );
    for (const row of rowsData(parents)) wholes.set(row.id, row);
  }
  const schedules = await schedulesOf([...rows, ...wholes.values()]);
  return rows.map((row) =>
    toTransaction(row, schedules, wholes.get(row.parent_id)),
  );
}

/** One transaction by its id, the whole of a split too; null if there is none. */
export async function readTransaction(id: string): Promise<StoredRow | null> {
  const byId = async (wanted: string): Promise<Row | undefined> => {
    const answer = await read(() =>
      runQuery(
        api
          .q("transactions")
          .filter({ id: wanted })
          .select([...FIELDS, "is_parent"])
          .options({ splits: "all" }),
      ),
    );
    return rowsData(answer)[0];
  };
  const row = await byId(id);
  if (row === undefined) return null;
  const parentId = idOrNull(row.parent_id);
  const parent = parentId === null ? undefined : await byId(parentId);
  const schedules = await schedulesOf([row, parent ?? {}]);
  return { transaction: toTransaction(row, schedules, parent) };
}

/** The parts of a split, in the order they were given; none for any other id. */
export async function readParts(id: string): Promise<readonly Transaction[]> {
  const whole = await readTransaction(id);
  if (whole === null || !whole.transaction.isSplit) return [];
  // By `sort_order`, highest first (`customizeQuery`): the first part has 0,
  // the next -1 (`makeSplitTransaction`).
  const answer = await read(() =>
    runQuery(
      api
        .q("transactions")
        .filter({ parent_id: id })
        .select(FIELDS)
        .options({ splits: "inline" }),
    ),
  );
  const { notes, amount, schedule } = whole.transaction;
  const schedules = new Map(schedule === null ? [] : [[schedule.id, schedule]]);
  return rowsData(answer).map((row) =>
    toTransaction(row, schedules, { notes, amount, schedule: schedule?.id }),
  );
}

/** `whole` is the split a part belongs to, if it was found. */
function toTransaction(
  row: Row,
  schedules: SchedulesById,
  whole?: {
    readonly notes?: unknown;
    readonly amount?: unknown;
    readonly schedule?: unknown;
  },
): Transaction {
  const parentNotes = whole?.notes;
  return {
    id: String(row.id),
    accountId: String(row.account),
    date: String(row.date),
    amount: integerOf(row.amount, "An amount was not an integer."),
    payeeId: idOrNull(row.payee),
    categoryId: idOrNull(row.category),
    notes: typeof row.notes === "string" ? row.notes : null,
    transferId: idOrNull(row.transfer_id),
    transferAccountId: idOrNull(row.transfer_account),
    parentId: idOrNull(row.parent_id),
    parentNotes: typeof parentNotes === "string" ? parentNotes : null,
    parentAmount:
      whole === undefined
        ? null
        : integerOf(whole.amount, "An amount was not an integer."),
    cleared: row.cleared === true,
    reconciled: row.reconciled === true,
    startingBalance: row.starting_balance_flag === true,
    // Selected only where a whole can be: a part, or a plain row, isn't one.
    isSplit: row.is_parent === true,
    schedule: schedules.get((whole ?? row).schedule) ?? null,
  };
}
