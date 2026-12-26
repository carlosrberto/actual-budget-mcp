// Where an account stands against its bank, what reconciling it locks, and
// what it must be to be reconciled, as plain functions over what the budget
// has (decision 0035). They run in the worker, on the copy the change is
// made in.
//
// Read in Actual 26.12.0 (the app's desktop-client/src/, at the tag
// v26.12.0):
// - the balance compared is the sum of every cleared transaction of the
//   account, whatever its date, a split by its whole's own amount
//   (`getClearedBalance`, accounts/reconciliation.ts: `splits: "none"`);
// - what is locked is every cleared, unreconciled transaction of the
//   account, only when that sum is the bank's balance (`lockTransactions`,
//   `finishReconciliation`);
// - a split's parts take both states from the whole (`makeChild`, in
//   loot-core's src/shared/transactions.ts), so locking the whole of a
//   cleared split also makes cleared a part stored otherwise.

import { ActualError } from "./errors.js";
import { formatAmount } from "./format.js";
import type {
  AccountReconciliation,
  BudgetFormat,
  ReconcileChange,
} from "./types.js";
import { accountOf, type BudgetParts, invalid } from "./write-rules.js";

/** What reconciling looks at of a transaction, or of a part of a split. */
export interface MarkedRow {
  readonly id: string;
  readonly accountId: string;
  readonly date: string;
  readonly amount: number;
  /** The whole it is a part of; null for a plain one, and for a whole. */
  readonly parentId: string | null;
  readonly cleared: boolean;
  readonly reconciled: boolean;
}

/** An account as reconciling reads it. */
export interface AccountRows {
  /** Its transactions, each split as its whole. */
  readonly wholes: readonly MarkedRow[];
  readonly lastReconciled: string | null;
}

/** A row to lock, and what of it to write. */
export interface LockedRow {
  readonly id: string;
  readonly reconciled: true;
  readonly cleared?: true;
}

/** The longest reason `checkReconcile` or `rowsToLock` gives. */
export const MAX_RECONCILE_REASON = 800;

/**
 * As much as one change may send. Actual's library sends a change of over
 * 4 MiB in several requests (`splitIntoSyncBatches`), and the locks and the
 * date must land together; this leaves room for the date.
 */
const MAX_SENT_BYTES = 4_000_000;
/** One field of a row but for its id, as `estimateMessageSize` counts it. */
const FIELD_BYTES = 130;

const isToLock = (row: MarkedRow) => row.cleared && !row.reconciled;

const sumOf = (rows: readonly MarkedRow[]) =>
  rows.reduce((sum, { amount }) => sum + amount, 0);

/** The instant Actual stored, milliseconds as text; null for none. */
export function instantOf(stored: unknown): string | null {
  if (typeof stored !== "string" || !/^\d{1,15}$/.test(stored)) return null;
  return new Date(Number(stored)).toISOString();
}

export function standingOf({
  wholes,
  lastReconciled,
}: AccountRows): AccountReconciliation {
  return {
    clearedBalance: sumOf(wholes.filter((row) => row.cleared)),
    unclearedBalance: sumOf(wholes.filter((row) => !row.cleared)),
    toLockCount: wholes.filter(isToLock).length,
    lastReconciled,
  };
}

/** As long an id as the tools take: any longer could be a file's own text. */
const MAX_NAMED_ID = 100;

/** A split by what finds it in Actual, its day and amount, and by its id. */
function nameOfSplit(
  { id, date, amount }: MarkedRow,
  format: BudgetFormat,
): string {
  const itsId = id.length > MAX_NAMED_ID ? "" : ` (id ${id})`;
  return `The split of ${date} for ${formatAmount(amount, format)}${itsId}`;
}

/**
 * What to write to lock the account's transactions, a split's parts too.
 * `parts` are those of every split of the budget, whatever their account.
 */
export function rowsToLock(
  accountId: string,
  { wholes }: AccountRows,
  parts: readonly MarkedRow[],
  format: BudgetFormat,
): LockedRow[] {
  const locking = wholes.filter(isToLock);
  const splits = new Set(locking.map(({ id }) => id));
  const theirs = parts.filter(
    ({ parentId }) => parentId !== null && splits.has(parentId),
  );
  // No other account's row is ever written. The query asks for this one's
  // alone, but a part can be stored with another account than its whole's.
  if (locking.some((row) => row.accountId !== accountId)) {
    throw new ActualError("actual-error", {
      reason: "A query returned another account's rows.",
    });
  }
  const stray = theirs.find((part) => part.accountId !== accountId);
  const strayed = locking.find(({ id }) => id === stray?.parentId);
  if (strayed !== undefined) {
    throw invalid(
      `${nameOfSplit(strayed, format)} has a part stored in another account. Any edit of that split in Actual, as of its notes, puts its parts back in its account. Nothing was changed.`,
    );
  }
  const rows: LockedRow[] = [
    ...locking.map(({ id }) => ({ id, reconciled: true as const })),
    ...theirs
      .filter((part) => !part.reconciled || !part.cleared)
      .map(({ id, cleared }) => ({
        id,
        reconciled: true as const,
        ...(cleared ? {} : { cleared: true as const }),
      })),
  ];
  const bytes = rows.reduce(
    (sum, { id, cleared }) =>
      sum +
      (FIELD_BYTES + Buffer.byteLength(id)) * (cleared === undefined ? 1 : 2),
    0,
  );
  if (bytes > MAX_SENT_BYTES) {
    throw invalid(
      "There are too many transactions to lock in one change: the person can reconcile this account in Actual. Nothing was changed.",
    );
  }
  return rows;
}

/**
 * Whether to reconcile, or `done`: nothing is left to lock, as after a first
 * call whose answer was lost. Throws when neither: another balance, another
 * number, or an account that can't be.
 *
 * A repeat can't be told from a number out of date, as Actual keeps nothing
 * of who reconciled or how many. So once none is left to lock and the
 * balance is the bank's, any number up to as many as are locked is
 * `done`, which writes nothing. More than that, or no date, no call can have
 * left.
 */
export function checkReconcile(
  asked: ReconcileChange,
  rows: AccountRows,
  budget: BudgetParts,
  format: BudgetFormat,
): "reconcile" | "done" {
  const { accountId, bankBalance, toLockCount } = asked;
  if (accountOf(accountId, budget).closed) {
    throw invalid("That account is closed. Nothing was changed.");
  }
  if (
    !Number.isSafeInteger(bankBalance) ||
    !Number.isSafeInteger(toLockCount) ||
    toLockCount < 0
  ) {
    throw invalid(
      "The balance must be a whole number of cents, and the number to lock 0 or more.",
    );
  }
  const now = standingOf(rows);
  const amount = (cents: number) =>
    `${formatAmount(cents, format)} (${cents} cents)`;
  const last =
    now.lastReconciled === null
      ? "It was never reconciled."
      : `It was last reconciled at ${now.lastReconciled}.`;
  const count = `Transactions to lock: ${now.toLockCount}, and the call says ${toLockCount}.`;
  if (now.clearedBalance !== bankBalance) {
    const difference = bankBalance - now.clearedBalance;
    const opposite =
      bankBalance === -now.clearedBalance
        ? " One is the other with the opposite sign: money owed, as on a credit card, is a negative balance."
        : "";
    throw new ActualError("balances-differ", {
      reason: `The bank's balance is ${amount(bankBalance)} and the cleared balance ${amount(now.clearedBalance)}: the difference is ${amount(difference)}.${opposite} ${count} ${last}`,
    });
  }
  if (now.toLockCount === toLockCount) return "reconcile";
  const locked = rows.wholes.filter((row) => row.reconciled).length;
  if (
    now.toLockCount === 0 &&
    now.lastReconciled !== null &&
    locked >= toLockCount
  ) {
    return "done";
  }
  throw new ActualError("changed-since", {
    reason: `The balances match, but the number doesn't. ${count} ${last} Read the account again, and show it to the person.`,
  });
}
