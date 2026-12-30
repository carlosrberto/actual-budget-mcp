// delete_category: deletes a category, giving what it has to another (decision
// 0051). What it has, and whether that lets it go, is the adapter's to check
// (src/actual/category-rules.ts).

import * as z from "zod";
import type { CategoryGroup, DeletedCategory } from "../actual/index.js";
import {
  categoriesOf,
  currentCategoryInput,
  pickGroup,
} from "./category-place.js";
import { defineChange, ON_YES } from "./define-change.js";
import {
  matching,
  type Named,
  namedInput,
  namedSchema,
  pick,
} from "./named.js";

const input = z.strictObject({
  category: namedInput("category"),
  current: currentCategoryInput,
  transferTo: namedInput("category")
    .optional()
    .describe(
      "The category, by id or exact name, that takes its transactions, what it has budgeted in every month, and its place in rules and schedules. Needed if it has any: ask the person which one, never choose it.",
    ),
  deleteAutomations: z
    .boolean()
    .default(false)
    .describe(
      "True if the person agrees to lose its budget automations: they aren't moved.",
    ),
});

const output = z.strictObject({
  deleted: z
    .boolean()
    .describe("False when it had been deleted already, and nothing was done."),
  category: namedSchema,
  transferredTo: namedSchema
    .nullable()
    .describe("What took all that `moved` says; null when nothing did."),
  moved: z
    .strictObject({
      transactions: z
        .int()
        .describe("Of every day, each part of a split counted."),
      budgetedMonths: z
        .int()
        .describe(
          "In how many months it had an amount budgeted, past ones and those to come: each was added to the other's.",
        ),
      rules: z.int().describe("Rules, and schedules, that named it."),
    })
    .nullable()
    .describe("Null when it was deleted alone, or already."),
  automationsDeleted: z.int(),
  notes: z
    .string()
    .nullable()
    .describe("What its notes said: they aren't moved to the other's."),
});

/**
 * The category to delete. By now a repeat finds it only among the deleted
 * ones, by its id, or by its name in the group it was in.
 */
function pickToDelete(
  groups: readonly CategoryGroup[],
  deleted: readonly DeletedCategory[],
  wanted: string,
  groupId: string,
): Named {
  const all = categoriesOf(groups);
  if (matching(all, wanted).length === 0) {
    const [gone] = matching(
      deleted.filter((item) => item.id === wanted || item.groupId === groupId),
      wanted,
    );
    if (gone !== undefined) return gone;
  }
  return pick(all, wanted, "category");
}

export const deleteCategory = defineChange({
  name: "delete_category",
  title: "Delete a category",
  description: `Deletes a category. It can't be undone: hiding it with update_category keeps everything, so offer that first. One with transactions, with an amount budgeted in any month, or named by a rule or a schedule needs \`transferTo\`, another category of its kind, spending or income: without it the call is refused, and says how much there is. ${ON_YES} Tell them that the transactions and the budgeted amounts of every month go to the other, so past months change too, and To Budget may; whether it kept its overspending is lost. An income category with budgeted amounts, in a tracking budget, is refused: Actual would lose them.`,
  input,
  output,
  destructive: true,
  idempotent: true,
  repeat: { by: "expected-state", states: ["current"] },
  run: ({ category, current, transferTo, deleteAutomations }, { budget }) =>
    budget.edit(async (open) => {
      const groups = await open.categoryGroups();
      const { id: groupId } = pickGroup(groups, current.group);
      const found = pickToDelete(
        groups,
        await open.deletedCategories(),
        category,
        groupId,
      );
      const target =
        transferTo === undefined
          ? null
          : pick(categoriesOf(groups), transferTo, "category");
      const { changed, had } = await open.deleteCategory({
        categoryId: found.id,
        current: { name: current.name, groupId, hidden: current.hidden },
        transferToId: target?.id ?? null,
        deleteAutomations,
      });
      const moved = target !== null && had !== null;
      return {
        deleted: changed,
        category: { id: found.id, name: found.name },
        transferredTo: moved ? { id: target.id, name: target.name } : null,
        moved: moved
          ? {
              transactions: had.transactions,
              budgetedMonths: had.budgetedMonths,
              rules: had.rules,
            }
          : null,
        automationsDeleted: had?.automations ?? 0,
        notes: had?.note ?? null,
      };
    }),
});
