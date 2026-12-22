// What a change must be to be written, as plain checks over what the
// budget has, so each is tested without Actual. They run in the worker,
// on the copy the change is made in, whatever the caller checked.
//
// Most are things Actual's library takes without a word and stores as
// something else. Read in @actual-app/api 26.12.0 (loot-core's
// src/server/transactions/, in dist/index.js):
// - a category on a row of an off-budget account, or on the whole of a
//   split, is dropped (`batchUpdateTransactions`);
// - a category on a transfer is cleared when both accounts are on
//   budget, or both off (`clearCategory`);
// - a row whose payee stands for an account is half a transfer until its
//   other side is made (`addTransfer`), which isn't done here;
// - an amount that isn't an integer, or an id of nothing, is stored.

import { isDay } from "./days.js";
import { ActualError } from "./errors.js";
import type {
  Account,
  CategoryChange,
  NewTransaction,
  Payee,
  Transaction,
} from "./types.js";

/** What of the budget the checks look at. */
export interface BudgetParts {
  readonly accounts: readonly Pick<Account, "id" | "offBudget" | "closed">[];
  readonly categoryIds: ReadonlySet<string>;
  readonly payees: readonly Payee[];
}

const MAX_NOTES = 500;
const MAX_NAME = 100;
/** Ten billion units: past any budget, and far from where numbers get inexact. */
const MAX_CENTS = 1_000_000_000_000;
/** One line of printable text. */
const ONE_LINE = /^[^\p{Cc}\p{Zl}\p{Zp}]*$/u;

function invalid(reason: string): ActualError {
  return new ActualError("invalid-request", { reason });
}

function notFound(reason: string): ActualError {
  return new ActualError("not-found", { reason });
}

function accountOf(id: string, { accounts }: BudgetParts) {
  const account = accounts.find((item) => item.id === id);
  if (account === undefined) throw notFound("No account has that id.");
  return account;
}

function checkCategoryExists(id: string, { categoryIds }: BudgetParts): void {
  if (!categoryIds.has(id)) throw notFound("No category has that id.");
}

const OFF_BUDGET =
  "That account is off budget, and its transactions can't have a category.";

function checkPayee(payee: NewTransaction["payee"], parts: BudgetParts): void {
  if (payee === null) return;
  if ("id" in payee) {
    const found = parts.payees.find((item) => item.id === payee.id);
    if (found === undefined) throw notFound("No payee has that id.");
    if (found.transferAccountId !== null) {
      throw invalid(
        "That payee is one of the budget's accounts, so this is a transfer, which this server doesn't make. Make it in Actual.",
      );
    }
    return;
  }
  const name = payee.newName;
  if (name.trim() !== name || name === "" || name.length > MAX_NAME) {
    throw invalid(
      `A payee's name must have 1 to ${MAX_NAME} characters, and no spaces around it.`,
    );
  }
  if (!ONE_LINE.test(name)) throw invalid("A payee's name must be one line.");
  const wanted = name.toLocaleLowerCase("en-US");
  if (
    parts.payees.some(
      (item) => item.name.trim().toLocaleLowerCase("en-US") === wanted,
    )
  ) {
    throw invalid(
      "A payee, or an account, already has that name: name it as an existing payee, not a new one.",
    );
  }
}

/** Throws unless the transaction can be stored as it is asked. */
export function checkNewTransaction(
  asked: NewTransaction,
  parts: BudgetParts,
): void {
  const account = accountOf(asked.accountId, parts);
  if (account.closed) throw invalid("That account is closed.");
  if (!isDay(asked.date)) {
    throw invalid("Dates must be real days, written YYYY-MM-DD.");
  }
  if (
    !Number.isSafeInteger(asked.amount) ||
    asked.amount === 0 ||
    Math.abs(asked.amount) > MAX_CENTS
  ) {
    throw invalid("The amount must be a whole number of cents, and not 0.");
  }
  if (asked.categoryId !== null) {
    checkCategoryExists(asked.categoryId, parts);
    if (account.offBudget) throw invalid(OFF_BUDGET);
  }
  checkPayee(asked.payee, parts);
  if (asked.notes !== null && asked.notes.length > MAX_NOTES) {
    throw invalid(`Notes can have at most ${MAX_NOTES} characters.`);
  }
}

/** A transaction as stored, and whether it is the whole of a split. */
export interface StoredRow {
  readonly transaction: Transaction;
  readonly isSplit: boolean;
}

/** Throws unless the category can be set on the row as it is now. */
export function checkCategoryChange(
  { transaction, isSplit }: StoredRow,
  { from, to }: CategoryChange,
  parts: BudgetParts,
): void {
  if (isSplit) {
    throw invalid(
      "That is the whole of a split, whose parts have the categories: give a part's id.",
    );
  }
  const account = accountOf(transaction.accountId, parts);
  if (to !== null) {
    checkCategoryExists(to, parts);
    if (account.offBudget) throw invalid(OFF_BUDGET);
    const other = parts.accounts.find(
      (item) => item.id === transaction.transferAccountId,
    );
    if (other !== undefined && other.offBudget === account.offBudget) {
      throw invalid(
        "That is a transfer between two on-budget accounts, which can't have a category.",
      );
    }
  }
  if (transaction.categoryId !== from) {
    throw new ActualError("changed-since", {
      reason:
        "The transaction's category isn't the one to be replaced: read it again, and say which one it has.",
    });
  }
}
