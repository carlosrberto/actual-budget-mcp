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

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as api from "@actual-app/api";
import type { SeedBudget, SeededBudget, SeedTransaction } from "./model.js";

const ALL_TIME = ["1900-01-01", "2999-12-31"] as const;

export async function seedBudgets(
  serverUrl: string,
  password: string,
  budgets: readonly SeedBudget[],
): Promise<SeededBudget[]> {
  const dataDir = await mkdtemp(join(tmpdir(), "actual-seed-"));
  try {
    await api.init({ serverURL: serverUrl, password, dataDir, verbose: false });
    const seeded: Omit<SeededBudget, "syncId" | "cloudFileId">[] = [];
    for (const budget of budgets) {
      await api.runImport(budget.name, async () => {
        seeded.push(await fill(budget));
      });
    }
    const files = await api.getBudgets();
    const result = budgets.map((budget, index) => {
      const remote = files.filter(
        (file) => file.state === "remote" && file.name === budget.name,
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

async function fill(
  budget: SeedBudget,
): Promise<Omit<SeededBudget, "syncId" | "cloudFileId">> {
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
          hidden: false,
        });
    for (const category of group.categories) {
      categoryIds[category.key] = await api.createCategory({
        name: category.name,
        group_id: groupId,
        is_income: group.income === true,
        hidden: false,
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

  const payees = await api.getPayees();
  const transferPayee = (accountKey: string): string => {
    const accountId = lookup(accountIds, accountKey, "account");
    const payee = payees.find((p) => p.transfer_acct === accountId);
    if (!payee)
      throw new Error(`No transfer payee for account "${accountKey}"`);
    return payee.id;
  };

  for (const row of budget.transactions) {
    await api.addTransactions(
      lookup(accountIds, row.account, "account"),
      [toImport(row, categoryIds, transferPayee)],
      { runTransfers: row.transferTo !== undefined },
    );
  }

  for (const account of budget.accounts) {
    if (account.closeAtEnd)
      await api.closeAccount(lookup(accountIds, account.key, "account"));
  }
  return { accountIds, categoryIds };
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
            category: lookup(categoryIds, split.category, "category"),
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
