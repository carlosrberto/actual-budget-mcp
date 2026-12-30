// What a category has that deleting it moves or loses: its transactions, what
// it has budgeted, the rules that name it, its automations and its notes.
// Reads only.
//
// Read in @actual-app/api 26.12.0 (loot-core, in dist/index.js), and relied on
// here:
// - A deleted category's transactions keep its id. `category_mapping` says
//   which one took them, and AQL's `transactions` reads the category through
//   it, so a filter by the other's id finds them.
// - What is budgeted is a row for a category and a month (`202611`), in
//   `zero_budgets`, or in `reflect_budgets` for a tracking budget
//   (`getBudgetTable`, src/server/budget/actions.ts). Actual moves those of
//   the months it has made alone (`doTransfer`, src/server/budget/base.ts),
//   which are the ones `getBudgetMonths` lists. A row of another month is
//   shown nowhere and counts nowhere, so it isn't counted here.
// - `getRules()` answers the rules that Actual can read, the only ones it
//   runs, with the ids of deleted categories already replaced by the one that
//   took over (`migrateIds`, src/server/rules/rule-utils.ts). A schedule's
//   rule is one of them.
// - A category's notes are the row of `notes` with its id. Deleting the
//   category leaves it there, where nothing shows it.

import * as api from "@actual-app/api";
import type { StoredCategory } from "./automation-rules.js";
import { automationLines } from "./automation-terms.js";
import { readStoredCategories } from "./automations.js";
import { readBudgetMonths } from "./budget-months.js";
import { percentagesNamed, percentagesOf } from "./category-rules.js";
import { ActualError } from "./errors.js";
import { isRecord } from "./plain-data.js";
import { integerData, integerOf, read, readPrefs, rowsData } from "./query.js";
import type { Category, CategoryUse } from "./types.js";

const isTracking = async () => (await readPrefs()).budgetType === "tracking";

async function countTransactions(categoryId: string): Promise<number> {
  return integerData(
    await read(() =>
      api.aqlQuery(
        api
          .q("transactions")
          .filter({ category: categoryId })
          .options({ splits: "all" })
          .calculate({ $count: "$id" }),
      ),
    ),
  );
}

/** What a category has budgeted in each month of the budget, but for 0. */
export async function readBudgetedByMonth(
  categoryId: string,
): Promise<ReadonlyMap<string, number>> {
  const table = (await isTracking()) ? "reflect_budgets" : "zero_budgets";
  const rows = rowsData(
    await read(() =>
      api.aqlQuery(
        api
          .q(table)
          .filter({ category: categoryId })
          .select(["month", "amount"]),
      ),
    ),
  );
  const months = new Set(await readBudgetMonths());
  const budgeted = new Map<string, number>();
  for (const { month, amount } of rows) {
    const text = String(month);
    const name = `${text.slice(0, 4)}-${text.slice(4)}`;
    const cents = integerOf(amount ?? 0, "A budget amount was not an integer.");
    if (months.has(name) && cents !== 0) budgeted.set(name, cents);
  }
  return budgeted;
}

/** Whether one of these conditions or actions has that id as its value. */
const names = (parts: readonly unknown[], id: string) =>
  parts.some(
    (part) =>
      isRecord(part) &&
      (Array.isArray(part.value) ? part.value.includes(id) : part.value === id),
  );

/** How many rules name something by its id, those of schedules included. */
export async function countRulesNaming(id: string): Promise<number> {
  const rules = await read(() => api.getRules());
  return rules.filter(({ conditions, actions }) =>
    names([...conditions, ...actions], id),
  ).length;
}

function countAutomations({ managed, stored, note }: StoredCategory): number {
  // A list that can't be read is there all the same.
  return managed ? (stored?.length ?? 1) : automationLines(note).length;
}

/** How many automations take a percentage of an income category by that name. */
export async function countPercentagesNamed(name: string): Promise<number> {
  return percentagesNamed(name, await readStoredCategories(), automationLines);
}

/** The category must be there: `not-found` otherwise. */
export async function readCategoryUse(
  category: Category,
): Promise<CategoryUse> {
  const all = await readStoredCategories();
  const stored = all.find(({ categoryId }) => categoryId === category.id);
  if (stored === undefined) throw new ActualError("not-found");
  const tracking = await isTracking();
  return {
    transactions: await countTransactions(category.id),
    // Actual shows no budgeted amount for income in an envelope budget.
    budgeted:
      category.income && !tracking
        ? new Map()
        : await readBudgetedByMonth(category.id),
    rules: await countRulesNaming(category.id),
    automations: countAutomations(stored),
    percentagesOfIt: category.income
      ? percentagesOf(category, all, automationLines)
      : 0,
    note: stored.note === "" ? null : stored.note,
  };
}
