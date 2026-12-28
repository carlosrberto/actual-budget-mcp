// What an update or a delete of a transaction that is there must be, as
// plain checks over what the budget has (decision 0028). As those of
// write-rules.ts, they run in the worker, on the copy the change is made in.
//
// One call changes one row, so what would touch another, or leave it
// wrong, is refused. Read in @actual-app/api 26.12.0 (loot-core's
// src/server/transactions/ and src/shared/transactions.ts, in
// dist/index.js):
// - a transfer is two rows that name each other: Actual rewrites or
//   deletes the other with one (`updateTransfer`, `removeTransfer`), which
//   isn't run here;
// - a part of a split has its whole's account, day and cleared state
//   (`makeChild`), and the parts' amounts add up to the whole's, or the
//   split is marked as wrong (`recalculateSplit`);
// - deleting the whole deletes the parts (`idsWithChildren`);
// - nothing there looks at `reconciled`; the app asks before it changes
//   anything but the notes or the category of such a row
//   (desktop-client's TransactionsTable.tsx).

import { ActualError } from "./errors.js";
import type {
  Payee,
  Transaction,
  TransactionFields,
  TransactionRemoval,
  TransactionState,
  TransactionUpdate,
} from "./types.js";
import {
  accountOf,
  type BudgetParts,
  checkAmount,
  checkDate,
  checkNotes,
  checkPayee,
  invalid,
  isPayee,
  OFF_BUDGET,
  type StoredRow,
} from "./write-rules.js";

/** Actual stores no notes as null or as empty text, and shows both alike. */
function sameNotes(one: string | null, other: string | null): boolean {
  return (one ?? "") === (other ?? "");
}

/** Of what is asked, the fields the transaction doesn't have so already. */
export function pending(
  stored: Transaction,
  { accountId, date, amount, payee, notes }: TransactionFields,
  payees: readonly Payee[],
): TransactionFields {
  return {
    ...(accountId === undefined || accountId === stored.accountId
      ? {}
      : { accountId }),
    ...(date === undefined || date === stored.date ? {} : { date }),
    ...(amount === undefined || amount === stored.amount ? {} : { amount }),
    ...(payee === undefined || isPayee(stored.payeeId, payee, payees)
      ? {}
      : { payee }),
    ...(notes === undefined || sameNotes(notes, stored.notes) ? {} : { notes }),
  };
}

/** Refuses a row that others go with, whatever the change. */
function checkPlain({ transaction }: StoredRow): void {
  if (transaction.isSplit) {
    throw invalid(
      "That is the whole of a split, which this server doesn't change or delete. Do it in Actual.",
    );
  }
  // Either is enough: a transfer whose other side is missing is one too.
  if (
    transaction.transferId !== null ||
    transaction.transferAccountId !== null
  ) {
    throw invalid(
      "That is a transfer between two accounts, whose two sides go together: this server doesn't change or delete one. Do it in Actual.",
    );
  }
}

function checkOpen({ accountId }: Transaction, parts: BudgetParts): void {
  if (accountOf(accountId, parts).closed) {
    throw invalid("That transaction's account is closed.");
  }
}

/** Refuses a row the person has checked against the bank, or an account began with. */
function checkUnlocked({ reconciled, startingBalance }: Transaction): void {
  if (reconciled) {
    throw invalid(
      "That transaction is reconciled: only its notes and its category can be changed. The person can unlock it in Actual first.",
    );
  }
  if (startingBalance) {
    throw invalid(
      "That is the account's starting balance: only its notes and its category can be changed here. Change it in Actual.",
    );
  }
}

/** Throws `changed-since` unless the transaction is what the call says. */
function checkCurrent(stored: Transaction, current: TransactionState): void {
  if (
    stored.accountId !== current.accountId ||
    stored.date !== current.date ||
    stored.amount !== current.amount ||
    stored.payeeId !== current.payeeId ||
    stored.categoryId !== current.categoryId ||
    !sameNotes(stored.notes, current.notes)
  ) {
    throw new ActualError("changed-since", {
      reason:
        "The transaction isn't what `current` says: read it again, show it to the person, and say what it is.",
    });
  }
}

/** Throws unless a part of a split keeps what it has from its whole. */
function checkPart(stored: Transaction, to: TransactionFields): void {
  if (stored.parentId === null) return;
  if (to.amount !== undefined) {
    throw invalid(
      "That is a part of a split, whose parts must add up to the whole: its amount can't be changed alone. Do it in Actual.",
    );
  }
  if (to.accountId !== undefined || to.date !== undefined) {
    throw invalid(
      "That is a part of a split, which has the account and the day of the whole. Change them in Actual.",
    );
  }
}

/** Throws unless the budget can hold each new value, by the rules of a new transaction. */
function checkFields(
  stored: Transaction,
  { accountId, date, amount, payee, notes }: TransactionFields,
  parts: BudgetParts,
): void {
  if (accountId !== undefined) {
    const account = accountOf(accountId, parts);
    if (account.closed) throw invalid("The account to move it to is closed.");
    if (account.offBudget && stored.categoryId !== null) {
      throw invalid(`${OFF_BUDGET} Clear its category first.`);
    }
  }
  if (date !== undefined) checkDate(date);
  if (amount !== undefined) checkAmount(amount);
  if (payee !== undefined) checkPayee(payee, parts);
  if (notes !== undefined) checkNotes(notes);
}

/** Throws unless the row can be changed as asked; `to` is what is `pending`. */
export function checkUpdate(
  row: StoredRow,
  { current, to }: TransactionUpdate,
  parts: BudgetParts,
): void {
  const stored = row.transaction;
  checkPlain(row);
  checkOpen(stored, parts);
  const { notes: _, ...others } = to;
  if (Object.keys(others).length > 0) checkUnlocked(stored);
  checkPart(stored, to);
  checkFields(stored, to, parts);
  checkCurrent(stored, current);
}

/** Throws unless the row can be deleted, alone, and is what the call says. */
export function checkRemoval(
  row: StoredRow,
  { current }: TransactionRemoval,
  parts: BudgetParts,
): void {
  const stored = row.transaction;
  checkPlain(row);
  if (stored.parentId !== null) {
    throw invalid(
      "That is a part of a split, whose parts must add up to the whole: it can't be deleted alone. Do it in Actual.",
    );
  }
  checkOpen(stored, parts);
  checkUnlocked(stored);
  checkCurrent(stored, current);
}
