// What a new transfer must be to be written, as plain checks (decision
// 0029), run in the worker like those of write-rules.ts.
//
// Read in @actual-app/api 26.12.0 (loot-core's
// src/server/transactions/transfer.ts, in dist/index.js): a category is
// cleared, without a word, when both accounts are on budget or both off
// (`clearCategory`).

import { isUuid } from "./ids.js";
import type { NewTransfer, Transaction } from "./types.js";
import {
  accountOf,
  type BudgetParts,
  checkAmount,
  checkCategoryExists,
  checkDate,
  checkNotes,
  invalid,
  usedKey,
} from "./write-rules.js";

/** Throws unless both sides can be stored as asked. */
export function checkNewTransfer(asked: NewTransfer, parts: BudgetParts): void {
  if (!isUuid(asked.fromId) || !isUuid(asked.toId)) {
    throw invalid("A transfer's ids must be UUIDs.");
  }
  if (asked.fromAccountId === asked.toAccountId) {
    throw invalid("A transfer is between two different accounts.");
  }
  const from = accountOf(asked.fromAccountId, parts);
  const to = accountOf(asked.toAccountId, parts);
  if (from.closed || to.closed) {
    throw invalid("One of the two accounts is closed.");
  }
  checkDate(asked.date);
  checkAmount(asked.amount);
  if (asked.amount < 0) {
    throw invalid("The amount moved must be positive: `from` loses it.");
  }
  if (asked.categoryId !== null) {
    checkCategoryExists(asked.categoryId, parts);
    if (from.offBudget === to.offBudget) {
      throw invalid(
        "A transfer has a category only between an on-budget account and an off-budget one: this one is within the budget, or all outside it.",
      );
    }
  }
  checkNotes(asked.notes);
}

/**
 * Throws unless the two rows found under a request's ids are the transfer
 * it asks for, still linked, in every field it sets.
 */
export function checkTransferRepeat(
  from: Transaction,
  to: Transaction,
  asked: NewTransfer,
): void {
  const same = (side: Transaction, accountId: string, amount: number) =>
    side.accountId === accountId &&
    side.amount === amount &&
    side.date === asked.date &&
    side.notes === asked.notes &&
    side.cleared === asked.cleared;
  const linked =
    from.transferId === to.id &&
    to.transferId === from.id &&
    from.transferAccountId === asked.toAccountId &&
    to.transferAccountId === asked.fromAccountId;
  // Only one side can have it: the other's is always none.
  const categoryId = from.categoryId ?? to.categoryId;
  if (
    !linked ||
    !same(from, asked.fromAccountId, -asked.amount) ||
    !same(to, asked.toAccountId, asked.amount) ||
    categoryId !== asked.categoryId
  ) {
    throw usedKey();
  }
}
