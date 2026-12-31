// What the changes to a budget (change-kinds/) are made with: reading the
// copy, writing in it, sending it, and reading back what was sent. The only
// module that writes in a copy. One change per open: a change that
// failed half-way stays in the copy, so nothing may be sent after it.
//
// Read in @actual-app/api 26.12.0 (loot-core's
// src/server/transactions/, in dist/index.js), and relied on here:
//
// - `transactions-batch-update` (`batchUpdateTransactions`) stores rows
//   as given: `added` with the id they bring, `updated` with the given
//   fields alone. Unlike `api.addTransactions`, it runs none of the
//   person's rules, which could change the category or the amount asked
//   for; what is taken from them is found apart (rules-run.ts,
//   schedule-link.ts, rule-fill.ts).
//   `learnCategories` left out, it learns no rule either; with
//   `runTransfers: false` it touches no other row. `deleted` marks the
//   row, and the parts of a split.
// - All the rows of one such message are written in the copy in one database
//   transaction (`batchMessages`, `applyMessages`), and leave in one request
//   while they are under 4 MB (`splitIntoSyncBatches`), which Actual's server
//   stores in one transaction too (sync-server's src/sync-simple.js, at the
//   tag v26.12.0). So they land together or not at all.
// - An account's last reconciled date is another message, `account-update`
//   (`updateAccount`, src/server/accounts/app.ts), which writes the given
//   fields alone: the date is milliseconds as text, as the app stores it
//   (`onDoneReconciling`, Account.tsx). So the date and the locks are two
//   database transactions of the copy, and still one request: a sync sends
//   every message since the last one (`getMessagesSince`, `_fullSync`), and
//   `deliver` syncs after both. No sync can take the first alone: the one
//   the library plans a second after a message has no session, which only
//   `deliver` gives it. If the second fails, `deliver` is never reached.
//   `api.batchBudgetUpdates` would make them one database transaction, but
//   it resolves before the messages are applied, and loses their failure.
// - What is budgeted for a category is `budget/budget-amount` (`setBudget`,
//   src/server/budget/actions.ts), which writes that amount alone; each is
//   a database transaction of the copy, and all leave in the one sync, as
//   the locks and the date do.
// - A move is `budget/transfer-category` (`transferCategory`, there too):
//   both amounts, from those the copy has, and a line at the end of the
//   month's notes (`addMovementNotes`), in one `batchMessages`, so in one
//   database transaction. The app sends the currency's code with it, "" for
//   none, which says the decimals of the amount in the line.
// - A category's automations are `budget/set-category-automations`
//   (`storeTemplates`, src/server/budget/goal-template.ts), which replaces
//   the list with the one given, as JSON text, and marks it as kept by
//   Actual's form (`source: "ui"`), in one `batchMessages`. It checks
//   nothing. With a month it then sets the goal of the category in it, as the
//   app does, never what is budgeted; with `cleanup` left out, the category's
//   end of month clean-up stays.
// - A schedule is changed by the messages its app sends
//   (src/server/schedules/app.ts). `schedule/update` replaces the conditions
//   it is given in the schedule's rule and keeps the others
//   (`updateConditions`); an action that sets the amount follows it
//   (`updateActions`). `schedule/create` keeps the id it is given, and
//   `schedule/skip-next-date` moves the next date on by one. Creating or
//   changing one that posts by itself wakes the schedule service at the next
//   sync, which deliver-change.ts prevents.
// - A category is added, changed, moved and deleted by the messages its app
//   sends (src/server/budget/app.ts), which are no part of the public API's
//   types but for the first two and the last. `category-create` answers the id
//   it makes: it takes none. `category-update` writes the fields it is given
//   alone, and `category-move` the group and the place, and also the places of
//   the others when there is no room between two (`shoveSortOrders`).
//   `category-delete` points `category_mapping`, and what an earlier delete
//   had pointed to this one, to `transferId`, and adds the budgeted amounts
//   of every month to it. It doesn't await those (`doTransfer`), but each is
//   in the batch before the first of them ends: `setBudget` reaches
//   `sendMessages`, which only adds to the batch, without awaiting anything.
//   So all of it is one database transaction.
// - A group is changed in the same way: `category-group-create` puts it last
//   and answers its id, `category-group-update` writes the fields it is given
//   alone, and `category-group-move` places it among all groups, income's too.
//   `category-group-delete` also deletes again each category deleted from it
//   before, which changes nothing.
// - A rule is added, changed and deleted by the messages its app sends
//   (src/server/rules/app.ts). `rule-add` answers the id it makes, and
//   `rule-update` takes the whole rule; one that isn't valid makes both answer
//   `{ error }` and write nothing. `rule-delete` answers false, and deletes
//   nothing, for the rule of a schedule. What the library runs follows each at
//   once (`onApplySync`).
// - Payees are merged by `payees-merge` (`mergePayees`,
//   src/server/db/index.ts): in one `batchMessages`, it points each one's row in
//   `payee_mapping`, and those of what was merged into it before, to the one
//   kept, and deletes it. No transaction, rule or schedule is written: each is
//   read through the mapping. What it leaves out in silence is in
//   merge-rules.ts.
// - A row's id is what a repeat is found by, not `imported_id`: a file
//   imported later, whose rows have ids of their own, skips rows with an
//   `imported_id` when it looks for the ones already there
//   (`matchTransactions`, strict id checking), and would add the same
//   payment again.
// - A deleted row keeps its id, marked `tombstone`, and stays deleted
//   when written again; a query sees it only `withDead()`.
// - `payee-create` (`insertPayee`) adds the payee and its row in
//   `payee_mapping`, with an id of its own.

import * as api from "@actual-app/api";
import {
  checkCovered,
  readStoredCategories,
  workOutAutomations,
} from "./automations.js";
import { readBudgetMonth } from "./budget-months.js";
import {
  readCategoryGroups,
  readDeletedCategories,
  readDeletedCategoryGroups,
  readDeletedPayees,
  readPayees,
} from "./categories.js";
import {
  countPercentagesNamed,
  countRulesNaming,
  readBudgetedByMonth,
  readCategoryUse,
} from "./category-use.js";
import {
  type BudgetChanges,
  changeKind,
  changesThrough,
} from "./change-kinds/index.js";
import type {
  ChangeCopy,
  ChangeWriter,
  RowGroup,
  RulesSay,
} from "./change-kinds/kind.js";
import { addDays, dayOf } from "./days.js";
import { ActualError } from "./errors.js";
import { budgetFormatFromPrefs } from "./format.js";
import { checkChangeable, checkFindable } from "./ids.js";
import { linkedTo, type NewRow, payingRows } from "./new-rows.js";
import { readPayeeUse } from "./payee-use.js";
import { read, readPrefs, rowsData, runQuery } from "./query.js";
import { readAccountRows, readSplitParts } from "./reconciliation.js";
import { readKnownRules, ruleWasDeleted } from "./rules.js";
import { openRules, type PersonRules } from "./rules-run.js";
import {
  findSchedule,
  readScheduleOf,
  scheduleFrom,
  whyNotChecked,
} from "./schedule-link.js";
import { STANDING_DAYS } from "./schedule-status.js";
import { amountCondition, dateCondition } from "./schedule-terms.js";
import {
  laterDayOf,
  nextDayOf,
  readSchedule,
  readScheduleRefs,
  readStoredNextDate,
  scheduleWasDeleted,
} from "./schedules.js";
import { readParts, readTransaction } from "./transactions.js";
import type { RuleOutcome, ScheduleNotChecked } from "./types.js";
import type { BudgetParts } from "./write-rules.js";

type Library = Awaited<ReturnType<typeof api.init>>;

/** The most times a stored next date is moved on: a year of a daily one, and more. */
const MAX_SKIPS = 400;

async function readBudget(): Promise<BudgetParts> {
  const accounts = await read(() => api.getAccounts());
  const groups = await readCategoryGroups();
  return {
    accounts: accounts.map((account) => ({
      id: account.id,
      offBudget: account.offbudget === true,
      closed: account.closed === true,
    })),
    categoryIds: new Set(
      groups.flatMap((group) => group.categories.map(({ id }) => id)),
    ),
    payees: await readPayees(),
  };
}

async function storedAutomations(categoryId: string) {
  const all = await readStoredCategories();
  return all.find((category) => category.categoryId === categoryId) ?? null;
}

/** How far apart in `sort_order` Actual's import puts the rows it adds. */
const SORT_STEP = 1024;

/**
 * The rows of the transaction at `place` in a list, ordered after those
 * before it. Rows sent in one message would all get the same `sort_order`,
 * the time (its default, loot-core's src/server/aql/schema), and come back
 * in any order on one day. Actual's import gives each `now − place × 1024`
 * (`reconcileTransactions`, src/server/accounts/sync.ts), listed newest,
 * and so first, as the list has them. A split's parts keep theirs.
 */
function inPlace(rows: readonly NewRow[], now: number, place: number) {
  return rows.map((row) =>
    row.sort_order === undefined
      ? { ...row, sort_order: now - place * SORT_STEP }
      : row,
  );
}

/** Whether a row with that id was there and was deleted. */
async function wasDeleted(id: string): Promise<boolean> {
  const rows = rowsData(
    await read(() =>
      runQuery(
        api
          .q("transactions")
          .filter({ id })
          .withDead()
          .select(["id", "tombstone"])
          .options({ splits: "all" }),
      ),
    ),
  );
  return rows.some((row) => row.tombstone === true);
}

function saidOf(rules: PersonRules, outcome: RuleOutcome): RulesSay {
  return {
    outcome,
    // With no rule that links one there is nothing to find, nor to warn of.
    found: rules.linkSchedules
      ? scheduleFrom(outcome)
      : { scheduleId: null, notChecked: null },
  };
}

/** Throws, before anything is sent, if Actual found the rule invalid. */
function checkRuleTaken<T extends object>(
  answer: T,
): asserts answer is Exclude<T, { error: unknown }> {
  if ("error" in answer) throw new ActualError("actual-error");
}

/** What a change may write, and the only messages that do. */
function writerOf(
  library: Library,
  now: () => number,
  wakeSchedules: () => void,
): ChangeWriter {
  let opened: Promise<PersonRules> | undefined;
  const linkedGroup = async ({ rows, found }: RowGroup) => {
    const { scheduleId, notChecked } =
      found ?? (await findSchedule(library, payingRows(rows), readPayees));
    return { linked: linkedTo(scheduleId, rows), notChecked };
  };
  return {
    async askRules(row) {
      // Read once, however many rows a change asks about.
      opened ??= openRules(library, readPayees);
      const rules = await opened;
      const outcome = await rules.run(row);
      rules.checkMadeNoPayee();
      return saidOf(rules, outcome);
    },
    async add(rows, found) {
      const { linked, notChecked } = await linkedGroup({ rows, found });
      await library.send("transactions-batch-update", {
        added: linked,
        runTransfers: false,
      });
      return notChecked;
    },
    async addEach(groups) {
      const added: NewRow[] = [];
      const notChecked: (ScheduleNotChecked | null)[] = [];
      // Read once: a later group stays after an earlier one however long
      // looking for their schedules takes.
      const start = now();
      // One after another: each may run the rules, which tell a payee they
      // made by the payees there are before and after.
      for (const [place, group] of groups.entries()) {
        const linked = await linkedGroup(group);
        added.push(...inPlace(linked.linked, start, place));
        notChecked.push(linked.notChecked);
      }
      await library.send("transactions-batch-update", {
        added,
        runTransfers: false,
      });
      return notChecked;
    },
    async update(...rows) {
      checkChangeable(rows.map(({ id }) => id));
      await library.send("transactions-batch-update", {
        // Its types leave null out; it is how none is stored
        // (`convertInputType`), and what the app sends.
        updated: rows as { id: string }[],
        runTransfers: false,
      });
    },
    async reconcile(accountId, rows) {
      checkChangeable(rows.map(({ id }) => id));
      await library.send("account-update", {
        id: accountId,
        last_reconciled: String(now()),
      });
      if (rows.length === 0) return;
      await library.send("transactions-batch-update", {
        updated: [...rows],
        runTransfers: false,
      });
    },
    async setBudgeted(month, amounts) {
      for (const { categoryId, amount } of amounts) {
        await library.send("budget/budget-amount", {
          category: categoryId,
          month,
          amount,
        });
      }
    },
    async moveBudgeted({ month, amount, fromId, toId }, currencyCode) {
      await library.send("budget/transfer-category", {
        month,
        amount,
        from: fromId,
        to: toId,
        currencyCode,
      });
    },
    async setAutomations(categoryId, list, month) {
      checkFindable("category", categoryId);
      await checkCovered(list);
      await library.send("budget/set-category-automations", {
        // Its types have no kind but its own; one it doesn't know stays.
        categoriesWithTemplates: [
          { id: categoryId, templates: [...list] as never },
        ],
        source: "ui",
        month,
      });
    },
    async updateSchedule(id, { amount, dates }, approximateDay) {
      checkFindable("schedule", id);
      wakeSchedules();
      await library.send("schedule/update", {
        schedule: { id },
        // Its types name each weekday; schedule-rules.ts has checked them.
        conditions: [
          ...(amount === undefined ? [] : [amountCondition(amount)]),
          ...(dates === undefined
            ? []
            : [dateCondition(dates, approximateDay)]),
        ] as never,
      });
    },
    async skipSchedule(id, day) {
      checkFindable("schedule", id);
      let next = await readStoredNextDate(id);
      for (let count = 0; next !== null && next <= day; count += 1) {
        if (count === MAX_SKIPS) {
          throw new ActualError("invalid-request", {
            reason:
              "The schedule is too far behind in Actual: the person opens Actual once, which moves it on. Nothing was changed.",
          });
        }
        await library.send("schedule/skip-next-date", { id });
        const moved = await readStoredNextDate(id);
        // It would never end, nor be what was asked for.
        if (moved === next) throw new ActualError("actual-error");
        next = moved;
      }
    },
    async completeSchedule(id) {
      checkFindable("schedule", id);
      wakeSchedules();
      await library.send("schedule/update", {
        schedule: { id, completed: true },
      });
    },
    async createSchedule(asked, payeeId) {
      const { id, name, postsAutomatically, accountId, amount, dates } = asked;
      wakeSchedules();
      await library.send("schedule/create", {
        schedule: { id, name, posts_transaction: postsAutomatically },
        // As the API's own `createSchedule` makes them (`scheduleModel`).
        conditions: [
          { field: "payee", op: "is", value: payeeId },
          { field: "account", op: "is", value: accountId },
          dateCondition(dates, true),
          amountCondition(amount),
        ] as never,
      });
    },
    async createCategory({ name, groupId, hidden, income }) {
      return await library.send("category-create", {
        name,
        groupId,
        hidden,
        isIncome: income,
      });
    },
    async updateCategory(id, fields) {
      // Its types ask for the whole category; it writes what it is given.
      await library.send("category-update", { id, ...fields } as never);
    },
    async moveCategory(id, groupId, targetId) {
      await library.send("category-move", { id, groupId, targetId });
    },
    async deleteCategory(id, transferToId) {
      await library.send("category-delete", {
        id,
        ...(transferToId === null ? {} : { transferId: transferToId }),
      });
    },
    async createCategoryGroup({ name, hidden }) {
      return await library.send("category-group-create", { name, hidden });
    },
    async updateCategoryGroup(id, fields) {
      // As `category-update`, for its types.
      await library.send("category-group-update", { id, ...fields } as never);
    },
    async moveCategoryGroup(id, targetId) {
      await library.send("category-group-move", { id, targetId });
    },
    async deleteCategoryGroup(id) {
      await library.send("category-group-delete", { id });
    },
    async createRule(rule) {
      const made = await library.send("rule-add", rule as never);
      checkRuleTaken(made);
      return made.id;
    },
    async updateRule(rule) {
      checkRuleTaken(await library.send("rule-update", rule as never));
    },
    async deleteRule(id) {
      if (!(await library.send("rule-delete", id))) {
        throw new ActualError("actual-error");
      }
    },
    async mergePayees(keepId, mergeIds) {
      await library.send("payees-merge", {
        targetId: keepId,
        mergeIds: [...mergeIds],
      });
    },
    async remove(id) {
      checkChangeable([id]);
      await library.send("transactions-batch-update", {
        deleted: [{ id }],
        runTransfers: false,
      });
    },
    payeeIdOf: async (payee) =>
      payee !== null && "newName" in payee
        ? await library.send("payee-create", { name: payee.newName })
        : (payee?.id ?? null),
  };
}

/**
 * Tells whether Actual's schedule service may have run in the copy: what it
 * changed would leave with ours (decision 0040). `wake` is called before a
 * message that may let it run; `check` throws if it may have.
 *
 * Read in @actual-app/api 26.12.0: a change plans a sync of the library's own
 * a second later (`scheduleFullSync`). With no session it fails, and the
 * service still runs after it, moving the dates of schedules that are paid,
 * unless `lastScheduleRun` is today (`advanceSchedulesAfterSync`): it isn't
 * from a `schedule/create` or `schedule/update` until the delivery sets it, nor
 * past midnight. The two are milliseconds apart, so only a process that froze
 * between them meets it.
 */
function watchSchedules(library: Library, today: () => string) {
  const openedOn = today();
  let awake = false;
  let ran = false;
  library.on("sync", (event: { type?: unknown }) => {
    const ended = ["success", "error", "unauthorized"].includes(
      String(event?.type),
    );
    if (ended && (awake || today() !== openedOn)) ran = true;
  });
  return {
    wake() {
      awake = true;
    },
    check() {
      if (ran) throw new ActualError("actual-error");
    },
  };
}

/**
 * The changes over an open copy. `deliver` sends what was made in it, and
 * resolves only once Actual's server has it (deliver-change.ts); an
 * `ActualError` of it other than `write-unconfirmed` means nothing was sent.
 * It calls `check` before anything can be sent, which throws if the copy may
 * hold more than the change. `now` is the time in milliseconds.
 */
export function createChanges(
  library: Library,
  deliver: (check: () => void) => Promise<void>,
  now: () => number = Date.now,
): BudgetChanges {
  const today = () => dayOf(new Date(now()));
  const service = watchSchedules(library, today);
  const writer = writerOf(library, now, service.wake);
  let used = false;

  const commit: ChangeCopy["commit"] = async (make) => {
    if (used) {
      throw new ActualError("invalid-request", {
        reason: "An open budget takes one change.",
      });
    }
    used = true;
    await read(() => make(writer));
    // `deliver` says itself when nothing was sent; anything it didn't
    // foresee may have come after.
    await deliver(service.check).catch((thrown) => {
      throw thrown instanceof ActualError
        ? thrown
        : new ActualError("write-unconfirmed");
    });
  };

  const copy: ChangeCopy = {
    transaction: readTransaction,
    parts: readParts,
    wasDeleted,
    budget: readBudget,
    payees: readPayees,
    deletedPayees: readDeletedPayees,
    payeeUse: readPayeeUse,
    categoryGroups: readCategoryGroups,
    deletedCategories: readDeletedCategories,
    deletedCategoryGroups: readDeletedCategoryGroups,
    rules: readKnownRules,
    ruleWasDeleted,
    rulesNaming: countRulesNaming,
    categoryUse: readCategoryUse,
    percentagesNamed: countPercentagesNamed,
    budgetedByMonth: readBudgetedByMonth,
    format: async () => budgetFormatFromPrefs(await readPrefs()),
    budgetMonth: readBudgetMonth,
    storedAutomations,
    workOutAutomations: async (month, categoryId) => {
      const category = await storedAutomations(categoryId);
      return workOutAutomations(library, month, category ? [category] : []);
    },
    accountRows: readAccountRows,
    splitParts: readSplitParts,
    today,
    scheduleOf: readScheduleOf,
    schedule: (id, without) =>
      readSchedule(id, addDays(today(), STANDING_DAYS), without),
    scheduleRefs: readScheduleRefs,
    scheduleWasDeleted,
    nextDay: nextDayOf,
    laterDay: laterDayOf,
    async linkOf(id, rowsOf) {
      const schedule = await readScheduleOf(id);
      if (schedule !== null) return { schedule, scheduleNotChecked: null };
      // The rules run in this copy: nothing may be sent from it after.
      used = true;
      const rows = payingRows(await rowsOf());
      const scheduleNotChecked = await whyNotChecked(library, rows, readPayees);
      return { schedule, scheduleNotChecked };
    },
    async askRulesAgain(row) {
      // As above: a payee they made stays in this copy.
      used = true;
      const rules = await openRules(library, readPayees);
      const outcome = await rules.run(row);
      return saidOf(
        rules,
        rules.madePayee() ? { notRun: "may-make-payee" } : outcome,
      );
    },
    commit,
    async change(id, make) {
      await commit(make);
      // Saved. A read that fails, or finds it gone (deleted by someone
      // meanwhile), must not look as if nothing had happened.
      const stored = await readTransaction(id).catch(() => null);
      if (stored === null) throw new ActualError("write-unconfirmed");
      return { transaction: stored.transaction, changed: true };
    },
    readBack: (use) =>
      use().catch(() => {
        throw new ActualError("write-unconfirmed");
      }),
  };

  return changesThrough((method, asked) =>
    changeKind(method).make(asked, copy),
  );
}
