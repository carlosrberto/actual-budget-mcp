// What adding, changing and deleting a category must be, as plain checks over
// the budget's groups (decision 0051). They run in the worker, on the copy the
// change is made in.
//
// Read in Actual 26.12.0 (loot-core's src/server/budget/app.ts, base.ts and
// src/server/db/index.ts, in @actual-app/api's dist/index.js):
// - `category-create` refuses a name that its group has, comparing with
//   SQLite's UPPER, which knows the letters of ASCII alone; it doesn't take
//   the group's income flag, which has to be given;
// - `category-update` and `category-move` check neither the name nor the
//   income flag;
// - `category-delete` adds the budgeted amounts to the other category for a
//   spending one alone (`doTransfer`): those of income are lost;
// - a category that isn't there, or is deleted, is changed all the same.
//
// A refusal never has a name, as those of budget-rules.ts: it is the budget's
// text. It may have counts, which the person must see.

import type { StoredCategory } from "./automation-rules.js";
import { ActualError } from "./errors.js";
import { checkPosition, isAt } from "./positions.js";
import type {
  Category,
  CategoryGroup,
  CategoryRemoval,
  CategoryState,
  CategoryUpdate,
  CategoryUse,
  NewCategory,
  Position,
} from "./types.js";
import { invalid, MAX_NAME, notFound, ONE_LINE } from "./write-rules.js";

/** What each refusal here ends with. */
export const SAVED_NOTHING = "Nothing was changed.";

/** Whether a person would read both as one name: case, and how it is encoded, aside. */
export function sameName(one: string, other: string): boolean {
  const fold = (name: string) =>
    name.normalize("NFC").trim().toUpperCase().toLowerCase();
  return fold(one) === fold(other);
}

export function checkName(name: string): void {
  if (name.trim() !== name || name === "" || name.length > MAX_NAME) {
    throw invalid(
      `A name must have 1 to ${MAX_NAME} characters, and no spaces around it.`,
    );
  }
  if (!ONE_LINE.test(name)) throw invalid("A name must be one line.");
}

export interface FoundCategory {
  readonly category: Category;
  readonly group: CategoryGroup;
}

export function findCategory(
  groups: readonly CategoryGroup[],
  id: string,
): FoundCategory | null {
  for (const group of groups) {
    const category = group.categories.find((item) => item.id === id);
    if (category !== undefined) return { category, group };
  }
  return null;
}

export const orderOf = (items: readonly { readonly id: string }[]) =>
  items.map(({ id }) => id);

export function groupOf(
  groups: readonly CategoryGroup[],
  id: string,
): CategoryGroup {
  const group = groups.find((item) => item.id === id);
  if (group === undefined) throw notFound("No category group has that id.");
  return group;
}

/** Throws if another of the group has that name, hidden or not. */
function checkNameIsFree(
  group: CategoryGroup,
  name: string,
  own: string | null,
): void {
  const taken = group.categories.some(
    (item) => item.id !== own && sameName(item.name, name),
  );
  if (taken) {
    throw invalid(
      `That group has a category with that name already: upper or lower case is the same, and it may be hidden. ${SAVED_NOTHING}`,
    );
  }
}

/**
 * Null to add it, or the id of the one there is: with that very name, as after
 * a first call whose answer was lost.
 */
export function checkNewCategory(
  asked: NewCategory,
  groups: readonly CategoryGroup[],
): { readonly group: CategoryGroup; readonly doneId: string | null } {
  const { name, groupId, hidden, position } = asked;
  checkName(name);
  const group = groupOf(groups, groupId);
  const same = group.categories.find(
    (item) => item.name === name && item.hidden === hidden,
  );
  if (same !== undefined) return { group, doneId: same.id };
  checkNameIsFree(group, name, null);
  if (position !== null) {
    checkPosition(orderOf(group.categories), null, position);
  }
  return { group, doneId: null };
}

/** Throws unless the category is what the call says. */
function checkCurrent(
  { category, group }: FoundCategory,
  current: CategoryState,
): void {
  const differs = [
    ...(category.name === current.name ? [] : ["name"]),
    ...(group.id === current.groupId ? [] : ["group"]),
    ...((category.hidden || group.hidden) === current.hidden ? [] : ["hidden"]),
  ];
  if (differs.length === 0) return;
  throw new ActualError("changed-since", {
    reason: `The category has another ${differs.join(", and another ")} than \`current\` says. Look at it again, and ask the person.`,
  });
}

/** What to write of a category, and where to move it. */
export interface CategoryWrite {
  readonly fields: { readonly name?: string; readonly hidden?: boolean };
  readonly move: {
    readonly groupId: string;
    readonly position: Position;
  } | null;
}

/** What to write; null when all of it is so already, as for a repeat. */
export function checkCategoryUpdate(
  { categoryId, current, to }: CategoryUpdate,
  groups: readonly CategoryGroup[],
): CategoryWrite | null {
  const found = findCategory(groups, categoryId);
  if (found === null) throw notFound("No category has that id.");
  const { category, group } = found;
  if (Object.values(to).every((value) => value === undefined)) {
    throw invalid("Say what to change.");
  }
  if (to.name !== undefined) checkName(to.name);
  const goesTo = groupOf(groups, to.groupId ?? group.id);
  const order = orderOf(goesTo.categories);
  if (to.position !== undefined) checkPosition(order, categoryId, to.position);
  const moves = goesTo.id !== group.id;
  const fields = {
    ...(to.name === undefined || to.name === category.name
      ? {}
      : { name: to.name }),
    ...(to.hidden === undefined || to.hidden === category.hidden
      ? {}
      : { hidden: to.hidden }),
  };
  const placed =
    !moves &&
    (to.position === undefined || isAt(order, categoryId, to.position));
  if (placed && Object.keys(fields).length === 0) return null;
  checkCurrent(found, current);
  if (moves && category.income !== goesTo.income) {
    throw invalid(
      `A category is moved between spending groups, or income ones, never from one kind to the other. ${SAVED_NOTHING}`,
    );
  }
  if (moves || fields.name !== undefined) {
    checkNameIsFree(goesTo, to.name ?? category.name, categoryId);
  }
  return {
    fields,
    move: placed
      ? null
      : { groupId: goesTo.id, position: to.position ?? "end" },
  };
}

const counted = (count: number, one: string, several = `${one}s`) =>
  `${count} ${count === 1 ? one : several}`;

/** What it has that has to go somewhere, in words; empty for nothing. */
function whatItHas(use: CategoryUse): string {
  const { transactions, budgeted, rules } = use;
  return [
    ...(transactions > 0 ? [counted(transactions, "transaction")] : []),
    ...(budgeted.size > 0
      ? [`an amount budgeted in ${counted(budgeted.size, "month")}`]
      : []),
    ...(rules > 0
      ? [
          `${counted(rules, "rule or schedule", "rules or schedules")} naming it`,
        ]
      : []),
  ].join(", ");
}

/** Throws unless that category can take what the other has. */
function checkTransfer(
  { category }: FoundCategory,
  transferToId: string,
  groups: readonly CategoryGroup[],
): void {
  if (transferToId === category.id) {
    throw invalid(
      `\`transferTo\` is the very category to delete. ${SAVED_NOTHING}`,
    );
  }
  const target = findCategory(groups, transferToId);
  if (target === null) throw notFound("`transferTo` is no category.");
  if (target.category.income !== category.income) {
    throw invalid(
      `Of \`transferTo\` and the category to delete, one is income and the other isn't: Actual doesn't move between them. ${SAVED_NOTHING}`,
    );
  }
}

/** Throws unless the category can be deleted as the call says. */
export function checkCategoryRemoval(
  { categoryId, current, transferToId, deleteAutomations }: CategoryRemoval,
  groups: readonly CategoryGroup[],
  use: CategoryUse,
): void {
  const found = findCategory(groups, categoryId);
  if (found === null) throw notFound("No category has that id.");
  checkCurrent(found, current);
  if (transferToId !== null) checkTransfer(found, transferToId, groups);
  if (found.category.income && use.budgeted.size > 0) {
    throw invalid(
      `This income category has an amount budgeted in ${counted(use.budgeted.size, "month")}, which Actual would lose, not move: set them to 0 first, or hide the category instead. ${SAVED_NOTHING}`,
    );
  }
  if (use.percentagesOfIt > 0) {
    throw invalid(
      `${counted(use.percentagesOfIt, "automation")} of other categories would stop working, as they budget a percentage of this one: the person changes them in Actual first. ${SAVED_NOTHING}`,
    );
  }
  const has = whatItHas(use);
  if (transferToId === null && has !== "") {
    throw invalid(
      `The category has ${has}. Give \`transferTo\`, the category that takes all of it, or hide this one instead, which keeps everything: ask the person which. ${SAVED_NOTHING}`,
    );
  }
  if (use.automations > 0 && !deleteAutomations) {
    throw invalid(
      `The category has ${counted(use.automations, "budget automation")}, which would be deleted with it: ask the person, then say \`deleteAutomations\`. ${SAVED_NOTHING}`,
    );
  }
}

/** A line of notes that budgets a percentage: what it is of. */
const PERCENTAGE_LINE = /%\s*of\s+(?:previous\s+)?(.+)$/i;

/** What an automation can take a percentage of that is no category. */
const NO_CATEGORY = ["all income", "available funds"];

/**
 * What each automation that budgets a percentage says that it is of. Actual
 * finds that income category by its id, or by its name in upper or lower case
 * (`checkPercentage`, category-template-context.ts), and works out none of a
 * category's automations when one of them names one that isn't there. `linesOf`
 * gives the automations that are lines in a category's notes.
 */
function percentageSources(
  categories: readonly StoredCategory[],
  linesOf: (note: string) => readonly string[],
): readonly string[] {
  return categories
    .flatMap(({ managed, stored, note }) =>
      managed
        ? (stored ?? [])
            .filter(({ type }) => type === "percentage")
            .map(({ category }) => category)
        : linesOf(note).map((line) => PERCENTAGE_LINE.exec(line)?.[1]),
    )
    .filter((source) => typeof source === "string")
    .filter((source) => !NO_CATEGORY.includes(source.toLowerCase()));
}

/** Whether Actual takes both for one name when it looks for an income category. */
const isNamed = (one: string, other: string) =>
  one.toLowerCase() === other.toLowerCase();

/** How many automations of other categories take a percentage of that one. */
export function percentagesOf(
  { id, name }: Pick<Category, "id" | "name">,
  categories: readonly StoredCategory[],
  linesOf: (note: string) => readonly string[],
): number {
  const others = categories.filter(({ categoryId }) => categoryId !== id);
  return percentageSources(others, linesOf).filter(
    (source) => source === id || isNamed(source, name),
  ).length;
}

/** How many automations take a percentage of an income category by that name. */
export const percentagesNamed = (
  name: string,
  categories: readonly StoredCategory[],
  linesOf: (note: string) => readonly string[],
): number =>
  percentageSources(categories, linesOf).filter((source) =>
    isNamed(source, name),
  ).length;

/**
 * The name that no income category has once this change is made, so that an
 * automation with it finds none; null when a change takes no name away. The
 * old name is the one in `current`, so that a repeat, which finds the new one,
 * tells the same.
 */
export function nameTakenAway(
  { categoryId, current, to }: CategoryUpdate,
  groups: readonly CategoryGroup[],
): string | null {
  const found = findCategory(groups, categoryId);
  if (to.name === undefined || !found?.category.income) return null;
  const left = groups
    .flatMap(({ categories }) => categories)
    .filter((item) => item.income && item.id !== categoryId)
    .map(({ name }) => name);
  return [to.name, ...left].some((name) => isNamed(name, current.name))
    ? null
    : current.name;
}
