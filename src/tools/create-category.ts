// create_category: adds a category to a group (decision 0051). It has no
// request key: a category is known by its name in its group, where the adapter
// finds it again (src/actual/category-rules.ts).

import * as z from "zod";
import {
  describePlaced,
  hiddenInput,
  nameInput,
  pickGroup,
  placedCategorySchema,
  placeIn,
  positionInput,
} from "./category-place.js";
import { defineChange, ON_YES } from "./define-change.js";
import { namedInput } from "./named.js";

const input = z.strictObject({
  name: nameInput,
  group: namedInput("category group"),
  hidden: hiddenInput.default(false),
  position: positionInput("category")
    .optional()
    .describe(
      'Where it goes in the group: "start", "end", {"before": …} or {"after": …} with another of its categories. Left out, it is the first.',
    ),
});

const output = z.strictObject({
  created: z
    .boolean()
    .describe(
      "False when the group had it already, with that very name, as after an earlier, equal call: nothing was added, and it is where `category` says.",
    ),
  category: placedCategorySchema,
});

export const createCategory = defineChange({
  name: "create_category",
  title: "Create a category",
  description: `Adds an empty category to a category group. ${ON_YES} First call list_categories with \`includeHidden\`: there may be one that serves, or a hidden one to show again with update_category. In the income group it is an income category. It has nothing budgeted: update_budget_month_amounts gives it an amount.`,
  input,
  output,
  destructive: false,
  idempotent: true,
  repeat: { by: "own-name", names: ["name", "group"] },
  run: ({ name, group, hidden, position }, { budget }) =>
    budget.edit(async (open) => {
      const groups = await open.categoryGroups();
      const goesTo = pickGroup(groups, group);
      const { changed, id, now } = await open.createCategory({
        name,
        groupId: goesTo.id,
        hidden,
        position:
          position === undefined ? null : placeIn(goesTo, position, groups),
      });
      return { created: changed, category: describePlaced(now, id) };
    }),
});
