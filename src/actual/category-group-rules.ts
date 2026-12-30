// What adding, changing and deleting a category group must be, as plain checks
// over the budget's groups (decision 0051).
//
// Read in Actual 26.12.0 (loot-core's src/server/budget/app.ts and
// src/server/db/index.ts, in @actual-app/api's dist/index.js):
// - `category-group-create` and `category-group-update` refuse a name that
//   another group has, hidden or not, comparing with SQLite's UPPER, which
//   knows the letters of ASCII alone; neither trims the name;
// - the budget page shows the income group after the spending ones, whatever
//   its place is among all of them, and offers no way to hide it (the app's
//   SidebarGroup.tsx);
// - `category-group-delete` deletes the categories in it too;
// - a rule can have a group in a condition (`category_group`), and nothing
//   changes it when the group is deleted: it then matches nothing.

import {
  checkName,
  groupOf,
  orderOf,
  SAVED_NOTHING,
  sameName,
} from "./category-rules.js";
import { ActualError } from "./errors.js";
import { checkPosition, isAt } from "./positions.js";
import type {
  CategoryGroup,
  CategoryGroupRemoval,
  CategoryGroupState,
  CategoryGroupUpdate,
  NewCategoryGroup,
  Position,
} from "./types.js";
import { invalid } from "./write-rules.js";

/** The groups that one can be placed among: spending ones, or income. */
export const groupOrder = (
  groups: readonly CategoryGroup[],
  income: boolean,
): readonly string[] =>
  orderOf(groups.filter((group) => group.income === income));

function checkNameIsFree(
  groups: readonly CategoryGroup[],
  name: string,
  own: string | null,
): void {
  if (groups.some((group) => group.id !== own && sameName(group.name, name))) {
    throw invalid(
      `The budget has a category group with that name already: upper or lower case is the same, and it may be hidden. ${SAVED_NOTHING}`,
    );
  }
}

/** Null to add it, or the id of the one there is with that very name. */
export function checkNewGroup(
  { name, hidden, position }: NewCategoryGroup,
  groups: readonly CategoryGroup[],
): string | null {
  checkName(name);
  const same = groups.find(
    (group) => group.name === name && group.hidden === hidden && !group.income,
  );
  if (same !== undefined) return same.id;
  checkNameIsFree(groups, name, null);
  if (position !== null) {
    checkPosition(groupOrder(groups, false), null, position);
  }
  return null;
}

function checkCurrent(group: CategoryGroup, current: CategoryGroupState): void {
  const differs = [
    ...(group.name === current.name ? [] : ["name"]),
    ...(group.hidden === current.hidden ? [] : ["hidden"]),
  ];
  if (differs.length === 0) return;
  throw new ActualError("changed-since", {
    reason: `The category group has another ${differs.join(", and another ")} than \`current\` says. Look at it again, and ask the person.`,
  });
}

/** What to write of a group, and its new place. */
export interface GroupWrite {
  readonly fields: { readonly name?: string; readonly hidden?: boolean };
  readonly position: Position | null;
}

/** What to write; null when all of it is so already, as for a repeat. */
export function checkGroupUpdate(
  { groupId, current, to }: CategoryGroupUpdate,
  groups: readonly CategoryGroup[],
): GroupWrite | null {
  const group = groupOf(groups, groupId);
  const { name, hidden, position } = to;
  if (name === undefined && hidden === undefined && position === undefined) {
    throw invalid("Say what to change.");
  }
  if (name !== undefined) checkName(name);
  const order = groupOrder(groups, group.income);
  if (position !== undefined) checkPosition(order, groupId, position);
  const placed = position === undefined || isAt(order, groupId, position);
  const fields = {
    ...(name === undefined || name === group.name ? {} : { name }),
    ...(hidden === undefined || hidden === group.hidden ? {} : { hidden }),
  };
  if (placed && Object.keys(fields).length === 0) return null;
  checkCurrent(group, current);
  if (group.income && fields.hidden === true) {
    throw invalid(
      `The income group can't be hidden: Actual shows no way to bring it back. ${SAVED_NOTHING}`,
    );
  }
  if (fields.name !== undefined) checkNameIsFree(groups, fields.name, groupId);
  return { fields, position: placed ? null : position };
}

/** Throws unless the group can be deleted; `rules` is how many name it. */
export function checkGroupRemoval(
  { groupId, current }: CategoryGroupRemoval,
  groups: readonly CategoryGroup[],
  rules: number,
): void {
  const group = groupOf(groups, groupId);
  checkCurrent(group, current);
  if (group.income) {
    throw invalid(`The income group can't be deleted. ${SAVED_NOTHING}`);
  }
  const { length } = group.categories;
  if (length > 0) {
    const hidden = group.categories.filter((item) => item.hidden).length;
    throw invalid(
      `The group has ${length} ${length === 1 ? "category" : "categories"} in it, of which ${hidden} hidden. Move them to another group, or delete them, one by one, or hide the group instead: ask the person which. ${SAVED_NOTHING}`,
    );
  }
  if (rules > 0) {
    throw invalid(
      `${rules} ${rules === 1 ? "rule has" : "rules have"} the group in a condition, which would match nothing without it: the person changes that in Actual first. ${SAVED_NOTHING}`,
    );
  }
}
