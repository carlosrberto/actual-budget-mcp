// A tool that changes the budget, over a fake one, for unit tests: what
// it asks the budget to change, what it answers, and what it logs. Only
// tests import it.

import { expect } from "vitest";
import type {
  BudgetEditor,
  BudgetedChange,
  BudgetedMove,
  CategoryChange,
  ClearedChange,
  NewTransaction,
  NewTransactions,
  NewTransfer,
  ReconcileChange,
  TransactionRemoval,
  TransactionUpdate,
} from "../actual/index.js";
import type { LogEntry } from "../log/index.js";
import { budgetAccess, editAccess } from "../tools/budget-access.js";
import type { ChangeTool } from "../tools/define-change.js";
import { ToolFailure } from "../tools/types.js";
import { ACCOUNTS, GROUPS, PAYEES, USD } from "./budget.js";
import { fakeEditor } from "./fake-reader.js";
import { month } from "./months.js";
import { row } from "./rows.js";

export const TODAY = "2026-12-22";
export const KEY = "a-key-for-this-one";
export const PAYEE_ID = "0b2d6c1e-6f0a-4c39-9d5e-2f6f2a3b4c5d";
export const ROW_ID = "7c9e6679-7425-40de-944b-e07fc1f90ae7";

/** A fake budget to change: what was asked of it, and logged. */
export function fakeBudgetToChange(given: Partial<BudgetEditor> = {}) {
  const logged: LogEntry[] = [];
  const created: NewTransaction[] = [];
  const createdMany: NewTransactions[] = [];
  const categorized: CategoryChange[] = [];
  const marked: ClearedChange[] = [];
  const reconciled: ReconcileChange[] = [];
  const transferred: NewTransfer[] = [];
  const updated: TransactionUpdate[] = [];
  const deleted: TransactionRemoval[] = [];
  const budgeted: BudgetedChange[] = [];
  const moved: BudgetedMove[] = [];
  let opened = 0;
  const editor = fakeEditor({
    accounts: async () => ACCOUNTS,
    categoryGroups: async () => GROUPS,
    payees: async () => PAYEES,
    format: async () => USD,
    transactions: async () => [],
    createTransaction: async (asked) => {
      created.push(asked);
      const { payee, ...rest } = asked;
      const payeeId =
        payee === null ? null : "id" in payee ? payee.id : PAYEE_ID;
      return {
        transaction: row({ ...rest, payeeId }),
        schedule: null,
        scheduleNotChecked: null,
        parts: [],
        changed: true,
      };
    },
    createTransactions: async (asked) => {
      createdMany.push(asked);
      return {
        changed: true,
        transactions: asked.transactions.map(({ payee, ...rest }) => ({
          transaction: row({
            ...rest,
            payeeId:
              payee === null ? null : "id" in payee ? payee.id : PAYEE_ID,
          }),
          schedule: null,
          scheduleNotChecked: null,
          parts: [],
          changed: true,
        })),
      };
    },
    setCategory: async (asked) => {
      categorized.push(asked);
      return {
        transaction: row({ id: asked.transactionId, categoryId: asked.to }),
        changed: true,
      };
    },
    setCleared: async (asked) => {
      marked.push(asked);
      const { cleared } = asked;
      return asked.transactions.map(({ transactionId, date, amount }) => ({
        transaction: row({ id: transactionId, date, amount, cleared }),
        changed: true,
      }));
    },
    reconcileAccount: async (asked) => {
      reconciled.push(asked);
      return {
        changed: true,
        lockedCount: asked.toLockCount,
        previousLastReconciled: null,
        now: {
          clearedBalance: asked.bankBalance,
          unclearedBalance: 0,
          toLockCount: 0,
          lastReconciled: "2026-12-22T10:00:00.000Z",
        },
      };
    },
    createTransfer: async (asked) => {
      transferred.push(asked);
      const { date, notes, cleared } = asked;
      return {
        from: row({
          id: asked.fromId,
          accountId: asked.fromAccountId,
          transferAccountId: asked.toAccountId,
          transferId: asked.toId,
          amount: -asked.amount,
          date,
          notes,
          cleared,
        }),
        to: row({
          id: asked.toId,
          accountId: asked.toAccountId,
          transferAccountId: asked.fromAccountId,
          transferId: asked.fromId,
          amount: asked.amount,
          date,
          notes,
          cleared,
        }),
        changed: true,
        schedule: null,
        scheduleNotChecked: null,
      };
    },
    updateTransaction: async (asked) => {
      updated.push(asked);
      const { payee, ...to } = asked.to;
      const previous = row({ id: asked.transactionId, ...asked.current });
      const payeeId =
        payee === undefined
          ? previous.payeeId
          : payee === null
            ? null
            : "id" in payee
              ? payee.id
              : PAYEE_ID;
      return {
        previous,
        transaction: { ...previous, ...to, payeeId },
        changed: true,
      };
    },
    deleteTransaction: async (asked) => {
      deleted.push(asked);
      return { previous: row({ id: asked.transactionId, ...asked.current }) };
    },
    setBudgeted: async (asked) => {
      budgeted.push(asked);
      const having = (field: "current" | "amount") =>
        month(
          Object.fromEntries(
            asked.categories.map((item) => [item.categoryId, item[field]]),
          ),
        );
      return {
        changed: true,
        before: having("current"),
        now: having("amount"),
      };
    },
    moveBudgeted: async (asked) => {
      moved.push(asked);
      const { fromId, toId, amount, fromBudgeted, toBudgeted } = asked;
      return {
        changed: true,
        before: month({ [fromId]: fromBudgeted, [toId]: toBudgeted }),
        now: month({
          [fromId]: fromBudgeted - amount,
          [toId]: toBudgeted + amount,
        }),
      };
    },
    ...given,
  });
  const source = {
    open: () => Promise.reject(new Error("opened for reading")),
    openToEdit: async () => {
      opened += 1;
      return editor;
    },
    dispose: () => undefined,
  };
  return {
    source,
    /** What makes a tool that changes it. */
    deps: {
      budget: editAccess(source),
      log: { write: (entry: LogEntry) => void logged.push(entry) },
    },
    logged,
    created,
    createdMany,
    categorized,
    marked,
    reconciled,
    transferred,
    updated,
    deleted,
    budgeted,
    moved,
    opened: () => opened,
  };
}

/** One such tool over a fake budget. */
export function setup(tool: ChangeTool, given: Partial<BudgetEditor> = {}) {
  const { source, deps, ...seen } = fakeBudgetToChange(given);
  const made = tool(deps);
  const call = async (args: Record<string, unknown>) =>
    (await made.run(made.input.parse(args), {
      budget: budgetAccess(source),
      today: () => TODAY,
    })) as Record<string, unknown>;
  const refused = async (args: Record<string, unknown>) => {
    const thrown = await call(args).then(
      () => undefined,
      (error: unknown) => error,
    );
    expect(thrown).toBeInstanceOf(ToolFailure);
    return thrown as ToolFailure;
  };
  return {
    call,
    refused,
    ...seen,
    accepts: (args: unknown) => made.input.safeParse(args).success,
  };
}
