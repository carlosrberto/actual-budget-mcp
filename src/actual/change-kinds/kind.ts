// What a kind of change is, and what it is given to be made with. Plain
// code and types: the main process loads the kinds too (for their names,
// and to log what was changed), and it never loads Actual's library. What
// calls the library is behind `ChangeCopy` (changes.ts).

import type { StoredCategory } from "../automation-rules.js";
import type { StoredAutomation } from "../automation-terms.js";
import type { GroupWrite } from "../category-group-rules.js";
import type { CategoryWrite } from "../category-rules.js";
import type { NewRow } from "../new-rows.js";
import type { MALFORMED } from "../plain-data.js";
import type { AccountRows, LockedRow, MarkedRow } from "../reconcile-rules.js";
import type { StoredRule } from "../rule-terms.js";
import type { KnownRule } from "../rules.js";
import type { StoredSchedule } from "../schedule-rules.js";
import type { LaterDay } from "../schedule-terms.js";
import type {
  BudgetedAmount,
  BudgetedMove,
  BudgetFormat,
  BudgetMonth,
  Category,
  CategoryGroup,
  CategoryGroupState,
  CategoryUse,
  DeletedCategory,
  DeletedCategoryGroup,
  DeletedPayee,
  FoundSchedule,
  Linked,
  MonthAutomations,
  NewCategory,
  NewSchedule,
  NewTransaction,
  Payee,
  PayeeUse,
  RuleOutcome,
  RulesNotUsed,
  ScheduleDates,
  ScheduleNotChecked,
  ScheduleRef,
  ScheduleUpdate,
  Transaction,
  Written,
} from "../types.js";
import type { BudgetParts, StoredRow } from "../write-rules.js";

/** One kind of change, whole: all that the rest of the server asks of it. */
export interface ChangeKind<Asked, Result> {
  /** What was asked, as it came from another process, checked. */
  parse(value: unknown): Asked | typeof MALFORMED;
  /** How long the reason of its refusal may be, when longer than any other's. */
  readonly maxReason?: number;
  /** The rows asked for, should nobody know whether it was saved. */
  idsAsked(asked: Asked): readonly string[];
  /** What it touched, for the log; null when it changed nothing. */
  touched(result: Result, asked: Asked): Touched | null;
  /** Checks it against the budget, and makes it unless it is done already. */
  make(asked: Asked, copy: ChangeCopy): Promise<Result>;
}

/** What a change made touched: ids as the budget has them. */
export interface Touched {
  readonly ids: readonly string[];
  /** The ids of what a transaction had and has no more. */
  readonly before?: TouchedBefore;
  readonly scheduleNotChecked?: ScheduleNotChecked | null;
  readonly rulesNotUsed?: RulesNotUsed | null;
}

export interface TouchedBefore {
  readonly account?: string;
  readonly payee?: string;
  readonly category?: string;
  readonly schedule?: string;
}

/** Fields of a row to replace; one left out stays, and null is none. */
export interface RowChange {
  readonly id: string;
  readonly account?: string;
  readonly category?: string | null;
  readonly payee?: string | null;
  readonly date?: string;
  readonly amount?: number;
  readonly notes?: string | null;
  readonly cleared?: boolean;
  readonly schedule?: string | null;
}

/** What the person's rules make of a row, and the schedule they name for it. */
export interface RulesSay {
  readonly outcome: RuleOutcome;
  readonly found: FoundSchedule;
}

/** The rows of one transaction, and the schedule found for it, if looked for. */
export interface RowGroup {
  readonly rows: readonly NewRow[];
  readonly found?: FoundSchedule | undefined;
}

/** What can be written in the copy, only while a change is being made. */
export interface ChangeWriter {
  /**
   * Runs the person's rules over a row to be added, and saves nothing. Throws
   * if they made a payee: it would be sent with the row. May be asked of
   * several rows: the rules are read once.
   */
  askRules(row: NewRow): Promise<RulesSay>;
  /**
   * Adds the rows, linked to the schedule they pay: the one found already, if
   * given. Resolves to why it couldn't be looked for, if so.
   */
  add(
    rows: readonly NewRow[],
    found?: FoundSchedule,
  ): Promise<ScheduleNotChecked | null>;
  /**
   * Adds several transactions in one message, each group linked to the
   * schedule it pays, and listed in the order given: `add` for each group,
   * sent at once. Resolves to each group's `add` would.
   */
  addEach(
    groups: readonly RowGroup[],
  ): Promise<readonly (ScheduleNotChecked | null)[]>;
  /** Changes the rows given, all in one message: all of them, or none. */
  update(...rows: readonly RowChange[]): Promise<void>;
  /**
   * Locks the rows given, and sets the account's last reconciled date to
   * now. Both are in the copy before anything is sent, or it throws.
   */
  reconcile(accountId: string, rows: readonly LockedRow[]): Promise<void>;
  /** Sets what is budgeted for each in that month, and nothing else of it. */
  setBudgeted(month: string, amounts: readonly BudgetedAmount[]): Promise<void>;
  /**
   * Moves it from the present amounts, and adds Actual's own line to the
   * month's notes, all in one message. `currencyCode` is how the line writes
   * the amount: the budget's, "" for none.
   */
  moveBudgeted(move: BudgetedMove, currencyCode: string): Promise<void>;
  /**
   * Replaces a schedule's amount, its dates, or both, and nothing else of its
   * rule; new dates make Actual work out its next date again, from today.
   * `approximateDay` is how its date counts, which stays.
   */
  updateSchedule(
    id: string,
    to: ScheduleUpdate["to"],
    approximateDay: boolean,
  ): Promise<void>;
  /** Moves a schedule's next date on, until it is after `day`. */
  skipSchedule(id: string, day: string): Promise<void>;
  completeSchedule(id: string): Promise<void>;
  createSchedule(asked: NewSchedule, payeeId: string): Promise<void>;
  /**
   * Replaces a category's list of automations, whole, and the goal that Actual
   * shows for it in that month; not what is budgeted.
   */
  setAutomations(
    categoryId: string,
    list: readonly StoredAutomation[],
    month: string,
  ): Promise<void>;
  /** Adds a category, first in its group; its id. */
  createCategory(
    category: Pick<NewCategory, "name" | "groupId" | "hidden"> & {
      /** Its group's: Actual doesn't take it from there. */
      readonly income: boolean;
    },
  ): Promise<string>;
  /** Changes the fields given of a category, checking nothing. */
  updateCategory(id: string, fields: CategoryWrite["fields"]): Promise<void>;
  /** Puts it in that group before `targetId`; null for the end. */
  moveCategory(
    id: string,
    groupId: string,
    targetId: string | null,
  ): Promise<void>;
  /** Deletes it, after `transferToId`, if given, took what it has. */
  deleteCategory(id: string, transferToId: string | null): Promise<void>;
  /** Adds a spending group, the last of all; its id. */
  createCategoryGroup(group: CategoryGroupState): Promise<string>;
  /** Changes the fields given of a group. */
  updateCategoryGroup(id: string, fields: GroupWrite["fields"]): Promise<void>;
  /** Puts it before `targetId` among all groups; null for the end. */
  moveCategoryGroup(id: string, targetId: string | null): Promise<void>;
  /** Deletes it, and any category in it. */
  deleteCategoryGroup(id: string): Promise<void>;
  /** Adds a rule; its id. */
  createRule(rule: Omit<StoredRule, "id">): Promise<string>;
  /** Replaces the whole of a rule. */
  updateRule(rule: StoredRule): Promise<void>;
  deleteRule(id: string): Promise<void>;
  /** Gives all that `mergeIds` have to the other, and deletes them. */
  mergePayees(keepId: string, mergeIds: readonly string[]): Promise<void>;
  /** Deletes a transaction, and the parts of a split. */
  remove(id: string): Promise<void>;
  /** The id of a payee, made first if it is a new one. */
  payeeIdOf(payee: NewTransaction["payee"]): Promise<string | null>;
}

/** An open copy of the budget, which takes one change. */
export interface ChangeCopy {
  transaction(id: string): Promise<StoredRow | null>;
  /** The parts of a split, in their order. */
  parts(id: string): Promise<readonly Transaction[]>;
  /** Whether a row with that id was there and was deleted. */
  wasDeleted(id: string): Promise<boolean>;
  budget(): Promise<BudgetParts>;
  payees(): Promise<readonly Payee[]>;
  /** Those with one of these ids or names. */
  deletedPayees(wanted: readonly string[]): Promise<readonly DeletedPayee[]>;
  /** What each of them has, in the order asked. */
  payeeUse(ids: readonly string[]): Promise<readonly PayeeUse[]>;
  categoryGroups(): Promise<readonly CategoryGroup[]>;
  deletedCategories(): Promise<readonly DeletedCategory[]>;
  deletedCategoryGroups(): Promise<readonly DeletedCategoryGroup[]>;
  /** Every rule, in the order they run. */
  rules(): Promise<readonly KnownRule[]>;
  /** Whether a rule with that id was there and was deleted. */
  ruleWasDeleted(id: string): Promise<boolean>;
  /** How many rules have that id in a condition or an action. */
  rulesNaming(id: string): Promise<number>;
  /** What that category has, which deleting it moves or loses. */
  categoryUse(category: Category): Promise<CategoryUse>;
  /** How many automations take a percentage of income by that name. */
  percentagesNamed(name: string): Promise<number>;
  /** What it has budgeted in each month, but for 0. */
  budgetedByMonth(categoryId: string): Promise<ReadonlyMap<string, number>>;
  format(): Promise<BudgetFormat>;
  /** A month of the budget; `not-found` if it has no such month. */
  budgetMonth(month: string): Promise<BudgetMonth>;
  /** A category's automations as Actual stores them; null for no category. */
  storedAutomations(categoryId: string): Promise<StoredCategory | null>;
  /** The same, worked out for a month. */
  workOutAutomations(
    month: string,
    categoryId: string,
  ): Promise<MonthAutomations>;
  /** An account's transactions as reconciling needs them. */
  accountRows(accountId: string): Promise<AccountRows>;
  /** The parts of every split of the budget, whatever their account. */
  splitParts(): Promise<readonly MarkedRow[]>;
  /** The day it is. */
  today(): string;
  scheduleOf(id: string): Promise<ScheduleRef | null>;
  /**
   * A schedule, with what a change of it needs. `without` are transactions to
   * leave out of what pays it.
   */
  schedule(
    id: string,
    without?: readonly string[],
  ): Promise<StoredSchedule | null>;
  /** Every schedule, by its id and name. */
  scheduleRefs(): Promise<readonly ScheduleRef[]>;
  /** Whether a schedule with that id was there and was deleted. */
  scheduleWasDeleted(id: string): Promise<boolean>;
  /**
   * The first day those dates fall on from `from` on, null for none; throws
   * for a repetition that Actual finds no day for.
   */
  nextDay(dates: ScheduleDates, from: string): Promise<string | null>;
  /**
   * The day after `day` that a stored schedule falls on, by the `actualDate`
   * of its terms.
   */
  laterDay(actualDate: unknown, day: string): Promise<LaterDay>;
  /**
   * What a repeat says of the schedule: the one stored. With none, whether
   * it could be looked for, as the answer that said so may have been lost;
   * one found only now isn't linked. `rowsOf` gives the rows as first added.
   */
  linkOf(id: string, rowsOf: () => Promise<readonly NewRow[]>): Promise<Linked>;
  /** What the rules say by now of a row that is saved already. */
  askRulesAgain(row: NewRow): Promise<RulesSay>;
  /** Makes the one change, sends it, and resolves once the server has it. */
  commit(make: (write: ChangeWriter) => Promise<unknown>): Promise<void>;
  /** `commit` for one transaction, read back. */
  change(
    id: string,
    make: (write: ChangeWriter) => Promise<unknown>,
  ): Promise<Written>;
  /** Reads what a sent change left: a failure then is no failure of it. */
  readBack<T>(use: () => Promise<T>): Promise<T>;
}
