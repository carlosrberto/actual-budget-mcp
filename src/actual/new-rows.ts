// The rows of a new transaction, split or transfer, as Actual stores its
// own: plain data for `transactions-batch-update`, which stores them as
// given. A `payee` or `category` left out is none.
//
// Read in @actual-app/api 26.12.0 (loot-core, in dist/index.js):
// - a split is its whole, `is_parent`, and its parts, `is_child` with the
//   whole's `parent_id`, account, day, payee and cleared state, ordered by
//   `sort_order` from 0 down (`makeSplitTransaction`, `makeChild`);
// - a transfer is two rows with opposite amounts, each with the other's id
//   in `transfer_id` and the payee that stands for the other's account
//   (`addTransfer`). Actual gives the category to the on-budget side
//   (`clearCategory` keeps it when only one side is).

import { ActualError } from "./errors.js";
import type { NewTransaction, NewTransfer } from "./types.js";
import { accountOf, type BudgetParts } from "./write-rules.js";

/** A row as the library takes it; what is none is left out. */
export interface NewRow {
  readonly id: string;
  readonly account: string;
  readonly date: string;
  readonly amount: number;
  readonly cleared: boolean;
  readonly payee?: string;
  readonly category?: string;
  readonly notes?: string;
  readonly is_parent?: true;
  readonly is_child?: true;
  readonly parent_id?: string;
  readonly sort_order?: number;
  readonly transfer_id?: string;
  readonly schedule?: string;
}

/**
 * The rows with the schedule they pay: both sides of a transfer, and of a
 * split the whole alone, as Actual links its own (`addTransfer`,
 * `makeChild`).
 */
export function linkedTo(
  scheduleId: string | null,
  rows: readonly NewRow[],
): NewRow[] {
  return rows.map((row) =>
    scheduleId === null || row.is_child === true
      ? row
      : { ...row, schedule: scheduleId },
  );
}

/**
 * The rows that may pay a schedule, as the rules must see them. A split's
 * parts pay nothing by themselves. Its whole goes as a plain row, as in
 * Actual, which runs the rules first and divides it after
 * (`addTransactions`): given a whole without its parts, a rule that splits
 * throws (`execSplitActions`).
 */
export function payingRows(rows: readonly NewRow[]): NewRow[] {
  return rows
    .filter((row) => row.is_child !== true)
    .map(({ is_parent: _, ...plain }) => plain);
}

const categoryOf = (category: string | null) =>
  category === null ? {} : { category };
const notesOf = (notes: string | null) => (notes === null ? {} : { notes });

export function rowsOfTransaction(
  asked: NewTransaction,
  payeeId: string | null,
): NewRow[] {
  const shared = {
    account: asked.accountId,
    date: asked.date,
    cleared: asked.cleared,
    ...(payeeId === null ? {} : { payee: payeeId }),
  };
  const whole = {
    ...shared,
    id: asked.id,
    amount: asked.amount,
    ...categoryOf(asked.categoryId),
    ...notesOf(asked.notes),
  };
  if (asked.parts === undefined) return [whole];
  return [
    { ...whole, is_parent: true },
    ...asked.parts.map((part, index) => ({
      ...shared,
      id: part.id,
      amount: part.amount,
      category: part.categoryId,
      ...notesOf(part.notes),
      is_child: true as const,
      parent_id: asked.id,
      sort_order: 0 - index,
    })),
  ];
}

/** The payee that stands for an account; every account has one. */
function payeeFor(accountId: string, { payees }: BudgetParts): string {
  const payee = payees.find((item) => item.transferAccountId === accountId);
  if (payee === undefined) {
    throw new ActualError("not-found", {
      reason: "One of the accounts has no payee to stand for it.",
    });
  }
  return payee.id;
}

export function rowsOfTransfer(
  asked: NewTransfer,
  budget: BudgetParts,
): NewRow[] {
  const side = (
    id: string,
    accountId: string,
    amount: number,
    other: { readonly id: string; readonly accountId: string },
  ): NewRow => ({
    id,
    account: accountId,
    date: asked.date,
    amount,
    cleared: asked.cleared,
    payee: payeeFor(other.accountId, budget),
    ...(accountOf(accountId, budget).offBudget
      ? {}
      : categoryOf(asked.categoryId)),
    ...notesOf(asked.notes),
    transfer_id: other.id,
  });
  const from = { id: asked.fromId, accountId: asked.fromAccountId };
  const to = { id: asked.toId, accountId: asked.toAccountId };
  return [
    side(from.id, from.accountId, -asked.amount, to),
    side(to.id, to.accountId, asked.amount, from),
  ];
}
