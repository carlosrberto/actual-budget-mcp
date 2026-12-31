// The changes there are (decisions 0019, 0028, 0029, 0033, 0035, 0038 to
// 0040, 0046 and 0051 to 0053): the one place a new one is added. Its name here
// is its method on BudgetChanges and on the wire; the worker, the copy, a tool's
// access, the log and the fakes are all built from this list. None of it loads
// Actual's library.

import { createAutomation } from "./create-automation.js";
import { createCategory } from "./create-category.js";
import { createCategoryGroup } from "./create-category-group.js";
import { createRule } from "./create-rule.js";
import { createSchedule } from "./create-schedule.js";
import { createTransaction } from "./create-transaction.js";
import { createTransactions } from "./create-transactions.js";
import { createTransfer } from "./create-transfer.js";
import { deleteAutomation } from "./delete-automation.js";
import { deleteCategory } from "./delete-category.js";
import { deleteCategoryGroup } from "./delete-category-group.js";
import { deleteRule } from "./delete-rule.js";
import { deleteTransaction } from "./delete-transaction.js";
import type { ChangeKind } from "./kind.js";
import { mergePayees } from "./merge-payees.js";
import { moveBudgeted } from "./move-budgeted.js";
import { paySchedule } from "./pay-schedule.js";
import { reconcileAccount } from "./reconcile-account.js";
import { setBudgeted } from "./set-budgeted.js";
import { setCategory } from "./set-category.js";
import { setCleared } from "./set-cleared.js";
import { setSchedule } from "./set-schedule.js";
import { skipSchedule } from "./skip-schedule.js";
import { updateCategory } from "./update-category.js";
import { updateCategoryGroup } from "./update-category-group.js";
import { updateRule } from "./update-rule.js";
import { updateSchedule } from "./update-schedule.js";
import { updateTransaction } from "./update-transaction.js";

const CHANGE_KINDS = {
  createTransaction,
  createTransactions,
  createTransfer,
  setCategory,
  setCleared,
  reconcileAccount,
  updateTransaction,
  deleteTransaction,
  setBudgeted,
  moveBudgeted,
  setSchedule,
  updateSchedule,
  paySchedule,
  skipSchedule,
  createSchedule,
  createAutomation,
  deleteAutomation,
  createCategory,
  updateCategory,
  deleteCategory,
  createCategoryGroup,
  updateCategoryGroup,
  deleteCategoryGroup,
  createRule,
  updateRule,
  deleteRule,
  mergePayees,
  // Each one whole: what a kind left out would only fail once the change
  // it is about was saved.
} satisfies Record<string, ChangeKind<unknown, unknown>>;

type Kinds = typeof CHANGE_KINDS;

export type ChangeMethod = keyof Kinds;

type Args = { [M in ChangeMethod]: Parameters<Kinds[M]["make"]>[0] };
type Results = { [M in ChangeMethod]: Awaited<ReturnType<Kinds[M]["make"]>> };

export type ChangeArg<M extends ChangeMethod> = Args[M];
export type ChangeResult<M extends ChangeMethod> = Results[M];

/**
 * Every change, as a method. Each checks what it is asked against the
 * budget, sends one change, and answers only once Actual's server has it
 * (`write-unconfirmed` otherwise).
 */
export type BudgetChanges = {
  readonly [M in ChangeMethod]: (
    asked: ChangeArg<M>,
  ) => Promise<ChangeResult<M>>;
};

const CHANGE_METHODS = Object.keys(CHANGE_KINDS) as readonly ChangeMethod[];

/** Whether that is a change's name: `toString` and its like are not. */
export function isChangeMethod(name: unknown): name is ChangeMethod {
  return typeof name === "string" && Object.hasOwn(CHANGE_KINDS, name);
}

/** A change by its name, its argument and result typed by it. */
export function changeKind<M extends ChangeMethod>(
  method: M,
): ChangeKind<ChangeArg<M>, ChangeResult<M>> {
  // The compiler can't follow a name it doesn't know to its own types.
  return CHANGE_KINDS[method] as unknown as ChangeKind<
    ChangeArg<M>,
    ChangeResult<M>
  >;
}

/** Every change, each made by `run`, which is told which one it is. */
export function changesThrough(
  run: <M extends ChangeMethod>(
    method: M,
    asked: ChangeArg<M>,
  ) => Promise<ChangeResult<M>>,
): BudgetChanges {
  return Object.fromEntries(
    CHANGE_METHODS.map((method) => [
      method,
      (asked: ChangeArg<typeof method>) => run(method, asked),
    ]),
  ) as unknown as BudgetChanges;
}
