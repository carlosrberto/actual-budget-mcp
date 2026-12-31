// A tool that changes the budget, over a fake one, for unit tests: what
// it asks the budget to change, what it answers, and what it logs. Only
// tests import it.

import { expect } from "vitest";
import { automationsIn } from "../actual/automation-list.js";
import { automationFrom, storedFrom } from "../actual/automation-terms.js";
import type {
  AutomationRemoval,
  AutomationsApplying,
  BudgetEditor,
  BudgetedChange,
  BudgetedMove,
  CategoryChange,
  CategoryGroup,
  CategoryGroupRemoval,
  CategoryGroupUpdate,
  CategoryRemoval,
  CategoryUpdate,
  ClearedChange,
  NewAutomation,
  NewCategory,
  NewCategoryGroup,
  NewSchedule,
  NewTransaction,
  NewTransactions,
  NewTransfer,
  PayeeMerge,
  ReconcileChange,
  Rule,
  RuleParts,
  RuleRemoval,
  RuleUpdate,
  ScheduleLink,
  SchedulePayment,
  ScheduleSkip,
  ScheduleUpdate,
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
import { refOf, schedule } from "./schedules.js";

export const TODAY = "2026-12-22";
export const KEY = "a-key-for-this-one";
export const PAYEE_ID = "0b2d6c1e-6f0a-4c39-9d5e-2f6f2a3b4c5d";
export const ROW_ID = "7c9e6679-7425-40de-944b-e07fc1f90ae7";

/** The id a category gets when it is made. */
export const MADE_ID = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";

/** Budgets 400.00 every month. */
export const AUTOMATION = automationFrom(
  {
    directive: "template",
    priority: 1,
    type: "periodic",
    amount: 400,
    period: { period: "month", amount: 1 },
    starting: "2026-12-01",
  },
  40000,
);

/** Sets Food on what is paid to Corner Market. */
export const RULE: Rule = {
  id: "9b2e8c1a-5d3f-4e7a-8b6c-1f2a3b4c5d6e",
  text: 'If payee is "Corner Market": set the category to "Food".',
  parts: {
    stage: "default",
    conditionsOp: "and",
    conditions: [{ field: "payee", op: "is", value: "p1", direction: null }],
    actions: [{ does: "set-category", value: "food" }],
  },
  readOnly: null,
  schedule: null,
  named: [
    { kind: "payee", id: "p1", name: "Corner Market" },
    { kind: "category", id: "food", name: "Food" },
  ],
};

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
  const linked: ScheduleLink[] = [];
  const rescheduled: ScheduleUpdate[] = [];
  const paid: SchedulePayment[] = [];
  const skipped: ScheduleSkip[] = [];
  const planned: NewSchedule[] = [];
  const automated: NewAutomation[] = [];
  const unautomated: AutomationRemoval[] = [];
  const rehearsed: AutomationsApplying[] = [];
  const newCategories: NewCategory[] = [];
  const recategorized: CategoryUpdate[] = [];
  const removedCategories: CategoryRemoval[] = [];
  const newGroups: NewCategoryGroup[] = [];
  const regrouped: CategoryGroupUpdate[] = [];
  const removedGroups: CategoryGroupRemoval[] = [];
  const newRules: RuleParts[] = [];
  const changedRules: RuleUpdate[] = [];
  const removedRules: RuleRemoval[] = [];
  const mergedPayees: PayeeMerge[] = [];
  let opened = 0;
  let read = 0;
  const editor = fakeEditor({
    accounts: async () => ACCOUNTS,
    // As the arguments of the tests of applying automations say.
    budgetMonth: async () => month({ food: 30000, clubs: -550 }),
    categoryGroups: async () => GROUPS,
    deletedCategories: async () => [],
    deletedCategoryGroups: async () => [],
    payees: async () => PAYEES,
    deletedPayees: async () => [],
    rules: async () => [RULE],
    format: async () => USD,
    transactions: async () => [],
    schedules: async () => [schedule()],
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
    setSchedule: async (asked) => {
      linked.push(asked);
      const { transactionId: id, from, to } = asked;
      const now = to === null ? null : schedule({ id: to });
      return {
        changed: true,
        transaction: row({ id, schedule: now && refOf(now) }),
        previous: from === null ? null : { id: from, name: null },
        schedule: now,
        otherId: null,
        paysNextDate: now === null ? null : false,
      };
    },
    updateSchedule: async (asked) => {
      rescheduled.push(asked);
      const { amount } = asked.to;
      return {
        changed: true,
        previous: schedule(),
        schedule: schedule(amount === undefined ? {} : { amount }),
      };
    },
    paySchedule: async (asked) => {
      paid.push(asked);
      const { id, date, amount, categoryId, notes, cleared } = asked;
      const now = schedule({ nextDate: "2027-02-05" });
      return {
        changed: true,
        transaction: row({
          id,
          date,
          amount,
          categoryId,
          notes,
          cleared,
          schedule: refOf(now),
        }),
        other: null,
        schedule: now,
      };
    },
    skipSchedule: async (asked) => {
      skipped.push(asked);
      return {
        changed: true,
        previous: schedule(),
        schedule: schedule({ nextDate: "2027-02-05" }),
      };
    },
    createSchedule: async (asked) => {
      planned.push(asked);
      const { payee, dates, ...rest } = asked;
      return {
        changed: true,
        schedule: schedule({
          ...rest,
          payeeId: "id" in payee ? payee.id : PAYEE_ID,
          ...("once" in dates
            ? { nextDate: dates.once, recurrence: null }
            : { recurrence: dates.repeats }),
        }),
      };
    },
    createAutomation: async (asked) => {
      automated.push(asked);
      const { categoryId, terms } = asked;
      return {
        changed: true,
        shownInActual: false,
        removed: null,
        now: {
          categoryId,
          source: "automations",
          automations: automationsIn(storedFrom(terms, 1, "Rent"), {
            amount: 40000,
            parts: [40000],
          }),
          noteLines: [],
          projected: 40000,
          problem: null,
        },
      };
    },
    deleteAutomation: async (asked) => {
      unautomated.push(asked);
      return {
        changed: true,
        shownInActual: true,
        removed: AUTOMATION,
        now: {
          categoryId: asked.categoryId,
          source: "automations",
          automations: [],
          noteLines: [],
          projected: 0,
          problem: null,
        },
      };
    },
    rehearseAutomations: async (asked) => {
      rehearsed.push(asked);
      return {
        before: month({ food: 30000, clubs: -550 }),
        categories: asked.categoryIds.map((categoryId) => ({
          categoryId,
          amount: 40000,
          projected: 50000,
        })),
      };
    },
    createCategory: async (asked) => {
      newCategories.push(asked);
      const { name, groupId, hidden } = asked;
      const made = { id: MADE_ID, name, hidden };
      const now = GROUPS.map(
        (group): CategoryGroup =>
          group.id === groupId
            ? {
                ...group,
                categories: [
                  { ...made, income: group.income },
                  ...group.categories,
                ],
              }
            : group,
      );
      return { changed: true, id: MADE_ID, before: GROUPS, now };
    },
    updateCategory: async (asked) => {
      recategorized.push(asked);
      const { categoryId: id, to } = asked;
      const now = GROUPS.map((group) => ({
        ...group,
        categories: group.categories.map((category) =>
          category.id === id
            ? {
                ...category,
                name: to.name ?? category.name,
                hidden: to.hidden ?? category.hidden,
              }
            : category,
        ),
      }));
      return {
        changed: true,
        id,
        before: GROUPS,
        now,
        automationsStopped: 0,
      };
    },
    createCategoryGroup: async (asked) => {
      newGroups.push(asked);
      const made: CategoryGroup = {
        id: MADE_ID,
        name: asked.name,
        income: false,
        hidden: asked.hidden,
        categories: [],
      };
      return {
        changed: true,
        id: MADE_ID,
        before: GROUPS,
        now: [...GROUPS, made],
      };
    },
    updateCategoryGroup: async (asked) => {
      regrouped.push(asked);
      const { groupId: id, to } = asked;
      const now = GROUPS.map((group) =>
        group.id === id
          ? {
              ...group,
              name: to.name ?? group.name,
              hidden: to.hidden ?? group.hidden,
            }
          : group,
      );
      return { changed: true, id, before: GROUPS, now };
    },
    deleteCategoryGroup: async (asked) => {
      removedGroups.push(asked);
      return { changed: true };
    },
    createRule: async (parts) => {
      newRules.push(parts);
      return {
        changed: true,
        rule: { ...RULE, id: MADE_ID, parts },
        mayStop: [RULE],
      };
    },
    updateRule: async (asked) => {
      changedRules.push(asked);
      const parts = RULE.parts && { ...RULE.parts, ...asked.to };
      return {
        changed: true,
        previous: RULE,
        rule: { ...RULE, parts },
        mayStop: [],
      };
    },
    deleteRule: async (asked) => {
      removedRules.push(asked);
      return { changed: true, rule: RULE };
    },
    mergePayees: async (asked) => {
      mergedPayees.push(asked);
      const { keepId, mergeIds, transactionCount } = asked;
      const use = {
        splits: 0,
        favorite: false,
        learnsCategories: true,
        locations: 0,
      };
      return {
        changed: true,
        kept: { ...use, id: keepId, transactions: transactionCount },
        merged: mergeIds.map((id) => ({
          ...use,
          id,
          transactions: transactionCount / mergeIds.length,
        })),
        rules: 1,
        schedules: 0,
        disagreeing: [RULE],
      };
    },
    deleteCategory: async (asked) => {
      removedCategories.push(asked);
      return {
        changed: true,
        had: {
          transactions: 3,
          budgetedMonths: 2,
          rules: 1,
          automations: 0,
          note: null,
        },
      };
    },
    ...given,
  });
  const source = {
    open: async () => {
      read += 1;
      return editor;
    },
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
    linked,
    rescheduled,
    paid,
    skipped,
    planned,
    automated,
    unautomated,
    rehearsed,
    newCategories,
    recategorized,
    removedCategories,
    newGroups,
    regrouped,
    removedGroups,
    newRules,
    changedRules,
    removedRules,
    mergedPayees,
    opened: () => opened,
    /** How many times it was opened to read, not to change. */
    read: () => read,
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
