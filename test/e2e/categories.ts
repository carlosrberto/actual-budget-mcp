// What the tests of categories share: the budget's groups as list_categories
// has them, and short ways to say one.

import type { ListCategoriesOutput } from "../../src/tools/list-categories.js";
import type { Writer } from "./writes.js";

type Groups = ListCategoriesOutput["groups"];

/** Every group and category, hidden ones included. */
export const groupsOf = async (by: Writer): Promise<Groups> =>
  (
    await by.call<ListCategoriesOutput>("list_categories", {
      includeHidden: true,
    })
  ).groups;

/** The names in a group, in order. */
export async function namesIn(by: Writer, group: string): Promise<string[]> {
  const groups = await groupsOf(by);
  const found = groups.find(({ name }) => name === group);
  if (found === undefined) throw new Error(`No group is named ${group}`);
  return found.categories.map(({ name }) => name);
}

export interface PlacedAnswer {
  readonly id: string;
  readonly name: string;
  readonly group: { readonly name: string };
  readonly hidden: boolean;
  readonly hiddenByGroup: boolean;
}

export interface CategoryAnswer {
  readonly created?: boolean;
  readonly changed?: boolean;
  readonly category: PlacedAnswer;
}

/** A category's `current`. */
export const now = (name: string, group: string, hidden = false) => ({
  name,
  group,
  hidden,
});
