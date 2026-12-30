// update_category_group: renames, hides, shows and moves a category group
// (decision 0051). Which group a category is in is update_category's.

import * as z from "zod";
import {
  currentGroupInput,
  describePlacedGroup,
  foundByNewNameSchema,
  hiddenGroupInput,
  nameInput,
  pickRenamed,
  placedGroupSchema,
  positionInput,
  positionOf,
} from "./category-place.js";
import { defineChange, ON_YES } from "./define-change.js";
import { namedInput } from "./named.js";

const input = z.strictObject({
  group: namedInput("category group"),
  current: currentGroupInput,
  changes: z
    .strictObject({
      name: nameInput.optional(),
      hidden: hiddenGroupInput.optional(),
      position: positionInput("category group")
        .optional()
        .describe(
          'Its place among the spending groups, hidden ones included: "start", "end", {"before": …} or {"after": …} with another of them.',
        ),
    })
    .describe("What to change, at least one; what is left out stays."),
});

const output = z.strictObject({
  changed: z
    .boolean()
    .describe("False when it was all so already, and nothing was saved."),
  previous: placedGroupSchema,
  group: placedGroupSchema.describe("As it is now."),
  foundByNewName: foundByNewNameSchema("category group"),
});

export const updateCategoryGroup = defineChange({
  name: "update_category_group",
  title: "Update a category group",
  description: `Changes a category group itself: renames it, hides it with all its categories or shows it again, or changes its place, all in one call. To move a category to another group, use update_category. ${ON_YES} The income group can be renamed, but it stays last, and can't be hidden. Shown again, a group shows its categories but for those hidden themselves.`,
  input,
  output,
  destructive: true,
  idempotent: true,
  repeat: { by: "expected-state", states: ["current"] },
  run: ({ group, current, changes }, { budget }) =>
    budget.edit(async (open) => {
      const groups = await open.categoryGroups();
      const { name, hidden, position } = changes;
      const { found, foundByNewName } = pickRenamed(
        groups,
        group,
        name === undefined
          ? null
          : {
              from: current.name,
              to: name,
              // As the call leaves it, or a repeat would find another.
              among: groups.filter(
                (item) => item.hidden === (hidden ?? current.hidden),
              ),
            },
        "category group",
      );
      const { changed, id, before, now } = await open.updateCategoryGroup({
        groupId: found.id,
        current,
        to: {
          ...(name === undefined ? {} : { name }),
          ...(hidden === undefined ? {} : { hidden }),
          ...(position === undefined
            ? {}
            : { position: positionOf(position, groups, "category group") }),
        },
      });
      return {
        changed,
        previous: describePlacedGroup(before, id),
        group: describePlacedGroup(now, id),
        foundByNewName,
      };
    }),
});
