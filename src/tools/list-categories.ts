// list_categories: the category groups and their categories, in the
// order of Actual's budget page. Hidden ones are left out unless asked
// for, as that page folds them away. Being income is a category's own
// flag, not its group's (the two can differ), so each says its own.

import * as z from "zod";
import type { CategoryGroup } from "../actual/index.js";
import { defineTool, READS_ONLY } from "./define-tool.js";
import { leftOutOf, leftOutSchema } from "./left-out.js";

const input = z.strictObject({
  includeHidden: z
    .boolean()
    .default(false)
    .describe(
      "Also list hidden categories and groups. Off by default, as Actual's budget page hides them.",
    ),
});

const entry = {
  id: z.string(),
  name: z.string(),
  income: z.boolean(),
  hidden: z.boolean(),
};

const output = z.strictObject({
  groups: z.array(
    z.strictObject({
      ...entry,
      categories: z.array(
        z.strictObject({
          ...entry,
          income: z
            .boolean()
            .describe(
              "Whether it is an income category: its own flag, which can differ from its group's.",
            ),
          hidden: z.boolean().describe("Hidden itself, or in a hidden group."),
        }),
      ),
    }),
  ),
  leftOut: leftOutSchema,
});

export type ListCategoriesOutput = z.infer<typeof output>;

/** The answer, from what the adapter read. */
export function describeCategories(
  groups: readonly CategoryGroup[],
  includeHidden: boolean,
): ListCategoriesOutput {
  const all = groups.map((group) => ({
    ...group,
    categories: group.categories.map((category) => ({
      ...category,
      hidden: category.hidden || group.hidden,
    })),
  }));
  const shown = (item: { readonly hidden: boolean }) =>
    includeHidden || !item.hidden;
  const hiddenGroups = all.filter((group) => !shown(group));
  const hiddenCategories = all
    .flatMap((group) => group.categories)
    .filter((category) => !shown(category));
  const why =
    "Hidden in Actual. Their transactions still count in spending. Call again with includeHidden: true to list them.";
  return {
    groups: all.filter(shown).map((group) => ({
      id: group.id,
      name: group.name,
      income: group.income,
      hidden: group.hidden,
      categories: group.categories.filter(shown),
    })),
    leftOut: leftOutOf([
      { what: "hidden groups", count: hiddenGroups.length, why },
      { what: "hidden categories", count: hiddenCategories.length, why },
    ]),
  };
}

export const listCategories = defineTool({
  name: "list_categories",
  title: "List categories",
  description:
    "Lists the budget's category groups and their categories, with their ids, in the order of Actual's budget page. Says which are income. Hidden ones are left out unless includeHidden is true; `leftOut` says how many. It has no amounts: get_budget_month and get_spending_summary do.",
  input,
  output,
  hints: READS_ONLY,
  run: ({ includeHidden }, { budget }) =>
    budget.read(async (reader) =>
      describeCategories(await reader.categoryGroups(), includeHidden),
    ),
});
