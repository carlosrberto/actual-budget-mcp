// create_category_group: adds a spending group (decision 0051). It has no
// request key: a group is known by its name in the budget.

import * as z from "zod";
import {
  describePlacedGroup,
  hiddenGroupInput,
  nameInput,
  placedGroupSchema,
  positionInput,
  positionOf,
} from "./category-place.js";
import { defineChange, ON_YES } from "./define-change.js";

const input = z.strictObject({
  name: nameInput,
  hidden: hiddenGroupInput.default(false),
  position: positionInput("category group")
    .optional()
    .describe(
      'Where it goes among the spending groups: "start", "end", {"before": …} or {"after": …} with another of them. Left out, it is the last.',
    ),
});

const output = z.strictObject({
  created: z
    .boolean()
    .describe(
      "False when the budget had it already, with that very name, as after an earlier, equal call: nothing was added, and it is where `group` says.",
    ),
  group: placedGroupSchema,
});

export const createCategoryGroup = defineChange({
  name: "create_category_group",
  title: "Create a category group",
  description: `Adds an empty group for spending categories. ${ON_YES} First call list_categories with \`includeHidden\`: there may be one that serves, or a hidden one to show again with update_category_group. Then create_category adds categories to it, or update_category moves them there. Actual has one income group, and no other can be made.`,
  input,
  output,
  destructive: false,
  idempotent: true,
  repeat: { by: "own-name", names: ["name"] },
  run: ({ name, hidden, position }, { budget }) =>
    budget.edit(async (open) => {
      const { changed, id, now } = await open.createCategoryGroup({
        name,
        hidden,
        position:
          position === undefined
            ? null
            : positionOf(
                position,
                await open.categoryGroups(),
                "category group",
              ),
      });
      return { created: changed, group: describePlacedGroup(now, id) };
    }),
});
