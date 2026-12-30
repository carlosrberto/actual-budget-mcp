// update_category: renames, hides, shows and moves a category (decision 0051).
// The call says what it is now, and the adapter refuses if it is something
// else by then (src/actual/category-rules.ts).

import * as z from "zod";
import {
  categoriesOf,
  currentCategoryInput,
  describePlaced,
  foundByNewNameSchema,
  hiddenInput,
  isAsRenamed,
  nameInput,
  pickGroup,
  pickRenamed,
  placedCategorySchema,
  placeIn,
  positionInput,
} from "./category-place.js";
import { defineChange, ON_YES } from "./define-change.js";
import { namedInput } from "./named.js";

const input = z.strictObject({
  category: namedInput("category"),
  current: currentCategoryInput,
  changes: z
    .strictObject({
      name: nameInput.optional(),
      group: namedInput("category group").optional(),
      hidden: hiddenInput.optional(),
      position: positionInput("category")
        .optional()
        .describe(
          'Its place in the group it is in, or moves to: "start", "end", {"before": …} or {"after": …} with another category of that group, hidden ones included. Left out, it stays where it is, or goes to the end of another group.',
        ),
    })
    .describe("What to change, at least one; what is left out stays."),
});

const output = z.strictObject({
  changed: z
    .boolean()
    .describe("False when it was all so already, and nothing was saved."),
  previous: placedCategorySchema,
  category: placedCategorySchema.describe("As it is now."),
  automationsStopped: z
    .int()
    .describe(
      "Automations that budget a percentage of this income category by the name it had: they find it no more, so Actual works out none of the automations of the categories they are in. Tell the person, who writes the new name in them in Actual. list_budget_automations shows which.",
    ),
  foundByNewName: foundByNewNameSchema("category"),
});

export const updateCategory = defineChange({
  name: "update_category",
  title: "Update a category",
  description: `Renames a category, hides it or shows it again, moves it to another category group, or changes its place, all in one call. Its transactions, budgeted amounts, automations and rules stay with it. Renaming an income category stops the automations that budget a percentage of it by its name: say so before, and the answer counts them. ${ON_YES} A spending category can't go to the income group, nor an income one out of it. Hiding keeps everything, and takes it off Actual's budget page; in a tracking budget, also out of the month's budget totals. To move money between categories, use move_budgeted_amount.`,
  input,
  output,
  destructive: true,
  idempotent: true,
  repeat: { by: "expected-state", states: ["current"] },
  run: ({ category, current, changes }, { budget }) =>
    budget.edit(async (open) => {
      const groups = await open.categoryGroups();
      const currentGroup = pickGroup(groups, current.group);
      const { name, group, hidden, position } = changes;
      const goesTo =
        group === undefined ? currentGroup : pickGroup(groups, group);
      const { found, foundByNewName } = pickRenamed(
        categoriesOf(groups),
        category,
        name === undefined
          ? null
          : {
              from: current.name,
              to: name,
              among: goesTo.categories.filter((item) =>
                isAsRenamed(item, currentGroup, current.hidden, hidden),
              ),
            },
        "category",
      );
      const { changed, id, before, now, automationsStopped } =
        await open.updateCategory({
          categoryId: found.id,
          current: {
            name: current.name,
            groupId: currentGroup.id,
            hidden: current.hidden,
          },
          to: {
            ...(name === undefined ? {} : { name }),
            ...(group === undefined ? {} : { groupId: goesTo.id }),
            ...(hidden === undefined ? {} : { hidden }),
            ...(position === undefined
              ? {}
              : {
                  position: placeIn(goesTo, position, groups),
                }),
          },
        });
      return {
        changed,
        previous: describePlaced(before, id),
        category: describePlaced(now, id),
        automationsStopped,
        foundByNewName,
      };
    }),
});
