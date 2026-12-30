// delete_category_group: deletes a group with no category in it (decision
// 0051).

import * as z from "zod";
import { currentGroupInput } from "./category-place.js";
import { defineChange, ON_YES } from "./define-change.js";
import { matching, namedInput, namedSchema, pick } from "./named.js";

const input = z.strictObject({
  group: namedInput("category group"),
  current: currentGroupInput,
});

const output = z.strictObject({
  deleted: z
    .boolean()
    .describe("False when it had been deleted already, and nothing was done."),
  group: namedSchema,
});

export const deleteCategoryGroup = defineChange({
  name: "delete_category_group",
  title: "Delete a category group",
  description: `Deletes an empty category group. One with any category in it, hidden ones included, is refused: list_categories with \`includeHidden\` shows them, update_category moves each to another group, and delete_category deletes it. ${ON_YES} It can't be undone, and the income group can't be deleted. To put a group out of sight with its categories, hide it with update_category_group.`,
  input,
  output,
  destructive: true,
  idempotent: true,
  repeat: { by: "expected-state", states: ["current"] },
  run: ({ group, current }, { budget }) =>
    budget.edit(async (open) => {
      const groups = await open.categoryGroups();
      // By now a repeat finds it only among the deleted ones.
      const [gone] =
        matching(groups, group).length === 0
          ? matching(await open.deletedCategoryGroups(), group)
          : [];
      const { id, name } = gone ?? pick(groups, group, "category group");
      const { changed } = await open.deleteCategoryGroup({
        groupId: id,
        current,
      });
      return { deleted: changed, group: { id, name } };
    }),
});
