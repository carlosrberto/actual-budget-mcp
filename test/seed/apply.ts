// Writes seed budgets to a real Actual server through @actual-app/api.
// Runs once, in Vitest's global setup process, which is not the
// process any test file runs in: Actual's library holds one budget per
// process, and the adapter under test claims its own.
//
// Read in @actual-app/api 26.12.0 (dist/index.js) for what is relied on:
//
// - `runImport(name, fn)` (`api/start-import`, `api/finish-import`)
//   makes a local budget from the bundled default database, deletes its
//   expense categories, runs `fn` in import mode (no sync messages),
//   then uploads the whole file. An upload failure is only logged, so
//   the seed checks the server's file list afterwards. Making the budget
//   with the `create-budget` handler instead uploads it empty, and the
//   changes made after it never reached the server (tried first).
//   The budget keeps its income group "Income", with "Income" and
//   "Starting Balances".
// - `createAccount(account, initialBalance)` takes integer cents, adds
//   a `starting_balance_flag` row dated today (`currentDay()`), in the
//   "Starting Balances" category on budget, uncategorized off budget.
//   The seed moves that row to a fixed date with `updateTransaction`.
// - `addTransactions` (`api/transactions-add`) defaults to
//   `runTransfers: false`; with `true`, a row whose payee is an
//   account's transfer payee gets its other side made by Actual. A row
//   with `subtransactions` becomes a split parent with children.
// - `closeAccount(id)` with a zero balance only sets `closed`; with no
//   transactions at all it deletes the account instead.
// - After `finish-import` the budget stays loaded; outside
//   `NODE_ENV=test` syncing is then enabled (`_loadBudget`), so a change
//   made next goes up as a sync message on `api.sync()`. Under
//   `NODE_ENV=test` syncing stays disabled after a load, which is why
//   the e2e setup runs with `NODE_ENV=production`.
// - Every successful sync runs the schedule service unless the
//   budget's `lastScheduleRun` pref is today; the seed sets it first,
//   so the due schedules it makes stay unposted for the tests.
// - `key-make` (`keyMake`) makes an encryption key from a password and
//   resets the budget on the server with it (`resetSync`): a new
//   encrypted file, so the file list is read only after it.
// - `preferences/save` (`saveSyncedPrefs`) writes one synced pref, a
//   row of the `preferences` table, which is part of the budget file
//   and its sync messages like any other row.
// - `upload-budget` (`uploadBudget`, `upload`) uploads the budget file,
//   its local metadata.json included as it is (`exportBuffer`), then
//   saves `lastUploaded` as today locally.
// - `save-prefs` with `budgetName` (`saveMetadataPrefs`) renames the
//   file on the server (`/update-user-filename`) and saves the pref
//   with a sync message of dataset `prefs`; a later download receives
//   it in its sync, and `_applyMessages` calls `savePrefs` for it
//   without awaiting (`dist/index.js`, `_applyMessages`).
// - `createSchedule` takes a payee id, an account id, an amount, an
//   `amountOp` and a date (a string date is a one-off schedule).

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as api from "@actual-app/api";
import type {
  SeedBudget,
  SeededBudget,
  SeedRuleValue,
  SeedSchedule,
  SeedTransaction,
} from "./model.js";

/** Today as Actual's `currentDay()` writes it: local time, yyyy-MM-dd. */
export function today(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** A `lastUploaded` date far past Actual's upload frequency (7 days). */
export const LONG_AGO = "2001-01-01";

/**
 * What `init` answers: the library's own message handlers. Not
 * `api.internal`, which plain Node reads once, as null, when it imports
 * the library (a CommonJS module).
 */
type Library = Awaited<ReturnType<typeof api.init>>;

type Ids = Omit<SeededBudget, "syncId" | "cloudFileId">;

const ALL_TIME = ["1900-01-01", "2999-12-31"] as const;

export async function seedBudgets(
  serverUrl: string,
  password: string,
  budgets: readonly SeedBudget[],
  encryptionPasswords: Readonly<Record<string, string>> = {},
): Promise<SeededBudget[]> {
  const dataDir = await mkdtemp(join(tmpdir(), "actual-seed-"));
  try {
    const actual = await api.init({
      serverURL: serverUrl,
      password,
      dataDir,
      verbose: false,
    });
    const seeded: Ids[] = [];
    for (const budget of budgets) {
      let ids: Ids | undefined;
      await api.runImport(budget.name, async () => {
        ids = await fill(budget, actual);
      });
      if (!ids) throw new Error("unreachable");
      // The imported budget is loaded, with syncing on. Keep the
      // schedule service from posting the due schedules here.
      await actual.send("save-prefs", { lastScheduleRun: today() });
      if (budget.encrypted) {
        const encryptionPassword = encryptionPasswords[budget.name];
        if (encryptionPassword === undefined) {
          throw new Error(`No encryption password for "${budget.name}"`);
        }
        const made = await actual.send("key-make", {
          password: encryptionPassword,
        });
        if (made && typeof made === "object" && "error" in made && made.error) {
          throw new Error("key-make failed");
        }
      }
      if (budget.uploadedLongAgo) {
        // `upload-budget` exports the local metadata.json, this date in
        // it, then sets the date to today locally only.
        await actual.send("save-prefs", { lastUploaded: LONG_AGO });
        const uploaded = await actual.send("upload-budget");
        if (uploaded && typeof uploaded === "object" && "error" in uploaded) {
          throw new Error("upload-budget failed");
        }
      }
      await addRows(
        budget.transactions.filter((row) => row.afterUpload),
        ids,
      );
      await addBudgeted(budget, ids, actual);
      if (budget.renamedAfterUpload !== undefined) {
        await actual.send("save-prefs", {
          budgetName: budget.renamedAfterUpload,
        });
      }
      await api.sync();
      await actual.send("close-budget");
      seeded.push(ids);
    }
    const files = await api.getBudgets();
    const result = budgets.map((budget, index) => {
      const remote = files.filter(
        (file) =>
          file.state === "remote" &&
          file.name === (budget.renamedAfterUpload ?? budget.name),
      );
      if (remote.length !== 1 || !remote[0]?.groupId) {
        throw new Error(
          `Seeded budget "${budget.name}" is not on the server exactly once`,
        );
      }
      const ids = seeded[index];
      if (!ids) throw new Error("unreachable");
      return {
        ...ids,
        syncId: remote[0].groupId,
        cloudFileId: remote[0].cloudFileId,
      };
    });
    await api.shutdown();
    return result;
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
}

async function fill(budget: SeedBudget, actual: Library): Promise<Ids> {
  // Start from a budget with no expense categories, so every category
  // in it is one the seed declares.
  const groups = await api.getCategoryGroups();
  for (const group of groups) {
    if (!group.is_income) await api.deleteCategoryGroup(group.id);
  }
  const incomeGroup = groups.find((group) => group.is_income);
  if (!incomeGroup) throw new Error("The default budget has no income group");

  const categoryIds: Record<string, string> = {};
  for (const group of budget.groups) {
    const groupId = group.income
      ? incomeGroup.id
      : await api.createCategoryGroup({
          name: group.name,
          is_income: false,
          hidden: group.hidden === true,
        });
    for (const category of group.categories) {
      categoryIds[category.key] = await api.createCategory({
        name: category.name,
        group_id: groupId,
        is_income: group.income === true || category.isIncome === true,
        hidden: category.hidden === true,
      });
    }
  }

  const accountIds: Record<string, string> = {};
  for (const account of budget.accounts) {
    const id = await api.createAccount(
      {
        name: account.name,
        offbudget: account.offBudget === true,
        closed: false,
      },
      account.startingBalance.amount,
    );
    accountIds[account.key] = id;
    const rows = await api.getTransactions(id, ...ALL_TIME);
    const start = rows.filter((row) => row.starting_balance_flag);
    if (start.length !== 1 || !start[0]) {
      throw new Error(
        `Account "${account.name}" has no single starting balance row`,
      );
    }
    await api.updateTransaction(start[0].id, {
      date: account.startingBalance.date,
    });
  }

  const ids = { accountIds, categoryIds, payeeIds: {} };
  if (budget.inBulk) {
    await addInBulk(budget.transactions, ids);
  } else {
    await addRows(
      budget.transactions.filter((row) => !row.afterUpload && !row.afterClose),
      ids,
    );
  }

  for (const schedule of budget.dueSchedules ?? []) {
    const payee = await payeeOf(schedule, ids);
    await api.createSchedule({
      name: schedule.name,
      posts_transaction: true,
      payee,
      account: lookup(accountIds, schedule.account, "account"),
      amount: schedule.amount,
      amountOp: "is",
      date: today(),
    });
  }

  for (const [id, value] of Object.entries(budget.prefs ?? {})) {
    // The seed's ids are Actual's own pref ids, which the library types
    // as a union of literals; the e2e tests read each one back.
    await actual.send("preferences/save", { id: id as never, value });
  }

  await addSchedules(budget, ids, actual);

  // After the rows, which it would change: `addTransactions` runs rules.
  for (const rule of budget.payeeRules ?? []) {
    await api.createRule({
      stage: null,
      conditionsOp: "and",
      conditions: [
        { field: "payee", op: "is", value: await payeeNamed(rule.payee) },
      ],
      actions: [
        {
          field: "category",
          op: "set",
          value: lookup(categoryIds, rule.category, "category"),
        },
      ],
    });
  }

  for (const { payee, actions, pre } of budget.rules ?? []) {
    await api.createRule({
      stage: pre ? "pre" : null,
      conditionsOp: "and",
      conditions: [
        { field: "payee", op: "is", value: await payeeNamed(payee) },
      ],
      actions: await Promise.all(
        actions.map(async ({ value = null, ...action }) => ({
          ...action,
          value: await ruleValue(value, ids),
        })),
      ),
    } as never);
  }

  for (const { payee, categories } of budget.splitRules ?? []) {
    // As the app's rule editor makes them: each action says which part it
    // is for, and the last part takes what is left (`execSplitActions`).
    const part = (splitIndex: number, key: string, amount: object) => [
      { op: "set-split-amount", options: { splitIndex, ...amount } },
      {
        op: "set",
        field: "category",
        value: lookup(categoryIds, key, "category"),
        options: { splitIndex },
      },
    ];
    await api.createRule({
      stage: null,
      conditionsOp: "and",
      conditions: [
        { field: "payee", op: "is", value: await payeeNamed(payee) },
      ],
      actions: [
        ...part(1, categories[0], { method: "fixed-percent" }).map((action) =>
          action.op === "set-split-amount" ? { ...action, value: 50 } : action,
        ),
        ...part(2, categories[1], { method: "remainder" }),
      ],
    } as never);
  }

  for (const account of budget.accounts) {
    if (account.deleteAtEnd)
      await api.deleteAccount(lookup(accountIds, account.key, "account"));
    if (account.closeAtEnd)
      await api.closeAccount(lookup(accountIds, account.key, "account"));
  }
  await addRows(
    budget.transactions.filter((row) => row.afterClose),
    ids,
  );
  return { ...ids, payeeIds: await namedPayees() };
}

/** Adds rows in order; updates `ids.payeeIds` with any payee made. */
async function addRows(
  rows: readonly SeedTransaction[],
  ids: Ids,
): Promise<void> {
  const payees = await api.getPayees();
  const transferPayee = (accountKey: string): string => {
    const accountId = lookup(ids.accountIds, accountKey, "account");
    const payee = payees.find((p) => p.transfer_acct === accountId);
    if (!payee)
      throw new Error(`No transfer payee for account "${accountKey}"`);
    return payee.id;
  };
  for (const row of rows) {
    const accountId = lookup(ids.accountIds, row.account, "account");
    await api.addTransactions(
      accountId,
      [toImport(row, ids.categoryIds, transferPayee)],
      {
        runTransfers: row.transferTo !== undefined,
      },
    );
    if (row.arrivesOn !== undefined && row.transferTo !== undefined) {
      const otherId = lookup(ids.accountIds, row.transferTo, "account");
      const arrived = (
        await api.getTransactions(otherId, row.date, row.date)
      ).filter((t) => t.amount === -row.amount && t.transfer_id);
      if (arrived.length !== 1 || !arrived[0]) {
        throw new Error(`Can't find the transfer's other side on ${row.date}`);
      }
      // Actual keeps the two sides' amounts and notes the same, but not
      // their dates (`updateTransfer`).
      await api.updateTransaction(arrived[0].id, { date: row.arrivesOn });
    }
    if (row.reconciled) {
      const added = (
        await api.getTransactions(accountId, row.date, row.date)
      ).filter((t) => t.amount === row.amount && !t.reconciled);
      if (added.length !== 1 || !added[0]) {
        throw new Error(`Can't find the row to reconcile on ${row.date}`);
      }
      await api.updateTransaction(added[0].id, { reconciled: true });
    }
  }
  Object.assign(ids, { payeeIds: await namedPayees() });
}

/** Rows with no transfer or anything else done after they are added. */
async function addInBulk(
  rows: readonly SeedTransaction[],
  ids: Ids,
): Promise<void> {
  const noTransfers = () => {
    throw new Error("A budget added in bulk can't have transfers");
  };
  for (const [account, members] of Map.groupBy(rows, (row) => row.account)) {
    await api.addTransactions(
      lookup(ids.accountIds, account, "account"),
      members.map((row) => toImport(row, ids.categoryIds, noTransfers)),
    );
  }
}

async function payeeNamed(name: string): Promise<string> {
  const payees = await api.getPayees();
  return (
    payees.find((payee) => payee.name === name)?.id ??
    (await api.createPayee({ name }))
  );
}

async function ruleValue(value: SeedRuleValue | null, ids: Ids) {
  if (value === null || typeof value !== "object") return value;
  if ("category" in value) {
    return lookup(ids.categoryIds, value.category, "category");
  }
  if ("account" in value) {
    return lookup(ids.accountIds, value.account, "account");
  }
  if ("payee" in value) return payeeNamed(value.payee);
  return payeeOf({ name: "a rule", transferTo: value.payeeOfAccount }, ids);
}

/** The payee of a schedule: one by name, or the one an account has. */
async function payeeOf(
  {
    name,
    payee,
    transferTo,
  }: Pick<SeedSchedule, "name"> &
    Partial<Pick<SeedSchedule, "payee" | "transferTo">>,
  { accountIds }: Pick<Ids, "accountIds">,
): Promise<string> {
  if (transferTo === undefined) return payeeNamed(payee ?? "");
  const other = lookup(accountIds, transferTo, "account");
  const found = (await api.getPayees()).find((p) => p.transfer_acct === other);
  if (found === undefined) throw new Error(`No payee for "${name}"`);
  return found.id;
}

/**
 * Schedules, and the rows that pay them. A completed one is made, then
 * completed, as in the app.
 */
async function addSchedules(
  budget: SeedBudget,
  ids: Ids,
  actual: Library,
): Promise<void> {
  const made = new Map<string, string>();
  for (const schedule of budget.schedules ?? []) {
    const { name, amount, amountOp, date } = schedule;
    const payee = await payeeOf(schedule, ids);
    const id = await api.createSchedule({
      name,
      posts_transaction: schedule.posts === true,
      payee,
      account: lookup(ids.accountIds, schedule.account, "account"),
      amount,
      amountOp,
      date,
    });
    made.set(name, id);
    if (schedule.completed) {
      // `api.updateSchedule` refuses this field; the app uses this.
      await actual.send("schedule/update", {
        schedule: { id, completed: true },
      });
    }
  }
  for (const row of budget.transactions) {
    if (row.schedule === undefined) continue;
    const id = made.get(row.schedule);
    if (id === undefined) throw new Error(`No schedule "${row.schedule}"`);
    const accountId = lookup(ids.accountIds, row.account, "account");
    const [paid] = await api.getTransactions(accountId, row.date, row.date);
    if (paid === undefined) throw new Error("No row to link to its schedule");
    // `schedule` is a field of the app's rows its API types leave out.
    await api.updateTransaction(paid.id, { schedule: id } as object);
  }
}

/**
 * The budget page's own amounts. After the import, as a change synced
 * like any other: only then does the budget have its months.
 */
async function addBudgeted(
  budget: SeedBudget,
  ids: Ids,
  actual: Library,
): Promise<void> {
  const category = (key: string) => lookup(ids.categoryIds, key, "category");
  for (const { month, category: key, amount } of budget.budgeted ?? []) {
    await api.setBudgetAmount(month, category(key), amount);
  }
  for (const { month, category: key } of budget.rollsOver ?? []) {
    await api.setBudgetCarryover(month, category(key), true);
  }
  for (const { month, category: key } of budget.incomeRollsOver ?? []) {
    // `api.setBudgetCarryover` takes spending categories only; the app
    // sends this for an income one.
    await actual.send("budget/set-carryover", {
      startMonth: month,
      category: category(key),
      flag: true,
    });
  }
  for (const { month, amount } of budget.held ?? []) {
    await api.holdBudgetForNextMonth(month, amount);
  }
}

async function namedPayees(): Promise<Record<string, string>> {
  const named: Record<string, string> = {};
  for (const payee of await api.getPayees()) {
    if (!payee.transfer_acct && payee.name !== "") named[payee.name] = payee.id;
  }
  return named;
}

function toImport(
  row: SeedTransaction,
  categoryIds: Record<string, string>,
  transferPayee: (accountKey: string) => string,
): Omit<Parameters<typeof api.addTransactions>[1][number], never> {
  return {
    date: row.date,
    amount: row.amount,
    ...(row.transferTo !== undefined
      ? { payee: transferPayee(row.transferTo) }
      : row.payee !== undefined
        ? { payee_name: row.payee }
        : {}),
    ...(row.category !== undefined
      ? { category: lookup(categoryIds, row.category, "category") }
      : {}),
    ...(row.notes !== undefined ? { notes: row.notes } : {}),
    ...(row.cleared !== undefined ? { cleared: row.cleared } : {}),
    ...(row.splits !== undefined
      ? {
          subtransactions: row.splits.map((split) => ({
            amount: split.amount,
            ...(split.category !== undefined
              ? { category: lookup(categoryIds, split.category, "category") }
              : {}),
            ...(split.notes !== undefined ? { notes: split.notes } : {}),
          })),
        }
      : {}),
  };
}

function lookup(
  ids: Record<string, string>,
  key: string,
  what: string,
): string {
  const id = ids[key];
  if (id === undefined)
    throw new Error(`The seed names an unknown ${what} "${key}"`);
  return id;
}
