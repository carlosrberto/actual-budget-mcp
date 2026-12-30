// Deletes a category, once another took what it has (decision 0051).

import { checkCategoryRemoval, findCategory } from "../category-rules.js";
import { ActualError } from "../errors.js";
import { isRecord, isTextOrNull, MALFORMED } from "../plain-data.js";
import type { CategoryRemoval, CategoryRemoved } from "../types.js";
import { notFound } from "../write-rules.js";
import { categoryStateFrom } from "./category-args.js";
import type { ChangeCopy, ChangeKind } from "./kind.js";

/**
 * Throws, before anything is sent, unless each month's budgeted amount of both
 * is now the other category's. Actual adds them without waiting for one, so a
 * version of it where they came late would lose them unseen.
 */
async function checkAmountsMoved(
  copy: ChangeCopy,
  toId: string,
  moved: ReadonlyMap<string, number>,
  had: ReadonlyMap<string, number>,
): Promise<void> {
  const now = await copy.budgetedByMonth(toId);
  const months = new Set([...moved.keys(), ...had.keys(), ...now.keys()]);
  for (const month of months) {
    const both = (moved.get(month) ?? 0) + (had.get(month) ?? 0);
    if ((now.get(month) ?? 0) !== both) {
      throw new ActualError("actual-error", {
        reason:
          "Actual didn't move every budgeted amount to the other category, so nothing was sent.",
      });
    }
  }
}

export const deleteCategory: ChangeKind<CategoryRemoval, CategoryRemoved> = {
  parse(value) {
    if (!isRecord(value)) return MALFORMED;
    const { categoryId, transferToId, deleteAutomations } = value;
    const current = categoryStateFrom(value.current);
    return typeof categoryId === "string" &&
      isTextOrNull(transferToId) &&
      typeof deleteAutomations === "boolean" &&
      current !== MALFORMED
      ? { categoryId, current, transferToId, deleteAutomations }
      : MALFORMED;
  },

  idsAsked: ({ categoryId, transferToId }) => [
    categoryId,
    ...(transferToId === null ? [] : [transferToId]),
  ],

  touched: ({ changed }, asked) =>
    changed ? { ids: deleteCategory.idsAsked(asked) } : null,

  async make(asked, copy) {
    const { categoryId, transferToId } = asked;
    const groups = await copy.categoryGroups();
    const found = findCategory(groups, categoryId);
    if (found === null) {
      const deleted = await copy.deletedCategories();
      if (deleted.some(({ id }) => id === categoryId)) {
        return { changed: false, had: null };
      }
      throw notFound("No category has that id.");
    }
    const use = await copy.categoryUse(found.category);
    checkCategoryRemoval(asked, groups, use);
    const target =
      transferToId === null || found.category.income
        ? null
        : { id: transferToId, had: await copy.budgetedByMonth(transferToId) };
    await copy.commit(async (write) => {
      await write.deleteCategory(categoryId, transferToId);
      if (target === null) return;
      await checkAmountsMoved(copy, target.id, use.budgeted, target.had);
    });
    return copy.readBack(async () => {
      const now = await copy.categoryGroups();
      if (
        findCategory(now, categoryId) !== null ||
        (transferToId !== null && findCategory(now, transferToId) === null)
      ) {
        throw new ActualError("write-unconfirmed");
      }
      const { transactions, budgeted, rules, automations, note } = use;
      return {
        changed: true,
        had: {
          transactions,
          budgetedMonths: budgeted.size,
          rules,
          automations,
          note,
        },
      };
    });
  },
};
