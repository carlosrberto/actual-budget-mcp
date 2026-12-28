// What marking transactions cleared or uncleared must be, as plain checks
// over what the budget has (decision 0033). As those of edit-rules.ts, they
// run in the worker, on the copy the change is made in: every transaction is
// checked before any is written, and one refused refuses them all.
//
// Read in Actual 26.12.0 (loot-core's src/shared/transactions.ts and
// src/server/transactions/, in @actual-app/api's dist/index.js; the app's
// desktop-client/src/, at the tag v26.12.0):
// - a split is marked by its whole: `updateTransaction` rebuilds each part
//   with `makeChild`, which copies the whole's cleared state over it. A part
//   has no button of its own (`StatusCell`, TransactionsTable.tsx), and one
//   selected alone is given its whole's state back;
// - each side of a transfer has its own state: `updateTransfer` copies the
//   account, payee, notes, amount and schedule to the other side, not
//   `cleared`, and `addTransfer` makes the other side uncleared;
// - the app leaves a reconciled transaction out when it marks several
//   (`onBatchEdit`, useTransactionBatchActions.ts), and only offers to
//   unlock a single one (TransactionsTable.tsx). The server code checks
//   nothing;
// - a starting balance is marked as any other: nothing looks at its flag.

import { ActualError, type ActualErrorCode } from "./errors.js";
import type { ClearedChange, ClearedTarget, Transaction } from "./types.js";
import {
  accountOf,
  type BudgetParts,
  invalid,
  type StoredRow,
} from "./write-rules.js";

/** The most one call marks: as many as one page of a search lists. */
export const MAX_CLEARED = 100;

/** The longest reason `checkCleared` gives: room to place each one refused. */
export const MAX_CLEARED_REASON = 1500;

/** What the budget has under an id asked for: a split with its parts, or none. */
export type FoundRow =
  | (StoredRow & { readonly parts: readonly Transaction[] })
  | { readonly gone: "deleted" | "unknown" };

/** What is wrong with the list by itself, before a budget is looked at. */
export function checkList({
  transactions,
}: Pick<ClearedChange, "transactions">): void {
  if (transactions.length === 0 || transactions.length > MAX_CLEARED) {
    throw invalid(`Give 1 to ${MAX_CLEARED} transactions.`);
  }
  const seen = new Set<string>();
  for (const [index, { transactionId }] of transactions.entries()) {
    if (seen.has(transactionId)) {
      throw invalid(
        `transactions[${index}] has the id of an earlier one: two payments that look alike are two transactions, each with its own id. Nothing was changed.`,
      );
    }
    seen.add(transactionId);
  }
}

/** The ids of the rows to write: those not so already, a split's parts too. */
export function rowsToMark(found: FoundRow, cleared: boolean): string[] {
  if ("gone" in found) return [];
  return [found.transaction, ...found.parts]
    .filter((row) => row.cleared !== cleared)
    .map(({ id }) => id);
}

interface Refusal {
  readonly code: ActualErrorCode;
  readonly why: string;
}

/** Each reason to refuse one, as the call is told it. */
export const REFUSALS = {
  unknown: { code: "not-found", why: "no transaction has that id" },
  deleted: { code: "not-found", why: "it was deleted" },
  part: {
    code: "invalid-request",
    why: "a part of a split, which is marked as a whole: give its `split.id` and `split.amount`",
  },
  differs: {
    code: "changed-since",
    why: "its day or amount isn't what the call says: read it again, and show it to the person",
  },
  // Not `changed-since`: a part's amount given for the whole is likelier, and
  // reading it again would give the same part. But it may have changed too.
  splitAmount: {
    code: "invalid-request",
    why: "a split, whose amount isn't the one given: give the whole's, which search_transactions has as `split.amount` on each of its parts, and if that isn't what you had, show it to the person",
  },
  reconciled: {
    code: "invalid-request",
    why: "it is reconciled: the person can unlock it in Actual first",
  },
  closed: { code: "invalid-request", why: "its account is closed" },
} satisfies Record<string, Refusal>;

function refusalOf(
  found: FoundRow,
  asked: ClearedTarget,
  cleared: boolean,
  budget: BudgetParts,
): Refusal | null {
  if ("gone" in found) return REFUSALS[found.gone];
  const { transaction, parts } = found;
  if (transaction.parentId !== null) return REFUSALS.part;
  if (transaction.isSplit && transaction.amount !== asked.amount) {
    return REFUSALS.splitAmount;
  }
  // Also for one that is so already: a wrong id must not pass for done. A
  // repeat still says what is there, as marking changes neither.
  if (transaction.date !== asked.date || transaction.amount !== asked.amount) {
    return REFUSALS.differs;
  }
  if (rowsToMark(found, cleared).length === 0) return null;
  if ([transaction, ...parts].some((row) => row.reconciled)) {
    return REFUSALS.reconciled;
  }
  return accountOf(transaction.accountId, budget).closed
    ? REFUSALS.closed
    : null;
}

/**
 * Throws unless every transaction can be marked, or is so already. Says
 * every one that can't, by its place in the list, and why. `found` is what
 * the budget has for each, in the same order.
 */
export function checkCleared(
  { transactions, cleared }: ClearedChange,
  found: readonly FoundRow[],
  budget: BudgetParts,
): void {
  const refused = new Map<Refusal, string[]>();
  for (const [index, asked] of transactions.entries()) {
    const there = found[index] ?? { gone: "unknown" };
    const refusal = refusalOf(there, asked, cleared, budget);
    if (refusal === null) continue;
    refused.set(refusal, [...(refused.get(refusal) ?? []), `[${index}]`]);
  }
  const [first, ...others] = refused.keys();
  if (first === undefined) return;
  const same = others.every(({ code }) => code === first.code);
  const which = [...refused].map(
    ([{ why }, places]) => `transactions${places.join(", ")}: ${why}.`,
  );
  throw new ActualError(same ? first.code : "invalid-request", {
    reason: `None of them was changed. ${which.join(" ")}`,
  });
}
