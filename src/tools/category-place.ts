// What the tools that change categories share: how a call says one, where it
// goes and what it is now, and how an answer says where it stands (decision
// 0051).

import * as z from "zod";
import type { Category, CategoryGroup, Position } from "../actual/index.js";
import {
  matching,
  type Named,
  namedInput,
  namedSchema,
  pick,
} from "./named.js";
import { ToolFailure } from "./types.js";

/** A new name, for a category or a group. */
export const nameInput = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .describe(
    "As it should be written, emojis included. One that is taken is refused, hidden ones included, and upper or lower case is the same.",
  );

/** Where it goes; `kind` is what it goes among. */
export const positionInput = (kind: "category" | "category group") =>
  z.union([
    z.enum(["start", "end"]),
    z.strictObject({ before: namedInput(kind) }),
    z.strictObject({ after: namedInput(kind) }),
  ]);

export type PositionAsked = z.output<ReturnType<typeof positionInput>>;

/** The same, by id: what it goes next to is found among `items`. */
export function positionOf(
  asked: PositionAsked,
  items: readonly Named[],
  kind: "category" | "category group",
): Position {
  if (typeof asked === "string") return asked;
  return "before" in asked
    ? { before: pick(items, asked.before, kind).id }
    : { after: pick(items, asked.after, kind).id };
}

/** What a category is now, for a change of it to say. */
export const currentCategoryInput = z
  .strictObject({
    name: z.string(),
    group: namedInput("category group"),
    hidden: z.boolean(),
  })
  .describe(
    "What the category is now, as list_categories (with includeHidden) gives it: `hidden` also when only its group is. If it isn't so by now, nothing is changed.",
  );

/** Whether a category is hidden itself. */
export const hiddenInput = z
  .boolean()
  .describe(
    "Whether it is hidden itself. In a hidden group it is hidden either way, until the group is shown.",
  );

/** What a group is now, for a change of it to say. */
export const currentGroupInput = z
  .strictObject({ name: z.string(), hidden: z.boolean() })
  .describe(
    "What the group is now, as list_categories (with includeHidden) gives it. If it isn't so by now, nothing is changed.",
  );

/** Whether a group is hidden, which hides all in it. */
export const hiddenGroupInput = z
  .boolean()
  .describe("Whether it is hidden, and with it all its categories.");

export const pickGroup = (
  groups: readonly CategoryGroup[],
  wanted: string,
): CategoryGroup => pick(groups, wanted, "category group");

export const categoriesOf = (
  groups: readonly CategoryGroup[],
): readonly Category[] => groups.flatMap((group) => group.categories);

/** A category's place in the group it goes in, next to another of that group. */
export function placeIn(
  { categories }: CategoryGroup,
  asked: PositionAsked,
  groups: readonly CategoryGroup[],
): Position {
  if (typeof asked !== "string") {
    const next = "before" in asked ? asked.before : asked.after;
    if (
      matching(categories, next).length === 0 &&
      matching(categoriesOf(groups), next).length > 0
    ) {
      throw new ToolFailure(
        "invalid-request",
        "What `position` names is in another category group. A category is placed next to one of the group it is in, or goes to: name one of those, or give `group` too.",
      );
    }
  }
  return positionOf(asked, categories, "category");
}

/**
 * Whether a category that has the new name can be the one the call is about,
 * renamed by an earlier, equal call: it is then hidden, or not, as that call
 * left it. One in a hidden group was said hidden whatever it was itself.
 */
export const isAsRenamed = (
  category: Category,
  wasIn: CategoryGroup,
  wasHidden: boolean,
  hidden: boolean | undefined,
): boolean =>
  hidden === undefined
    ? wasIn.hidden || category.hidden === wasHidden
    : category.hidden === hidden;

/** What an update says of how it found what it is about; `kind` is what. */
export const foundByNewNameSchema = (kind: "category" | "category group") =>
  z
    .boolean()
    .describe(
      `True when nothing has the name the call gave, and this ${kind} has the new name already, as an earlier, equal call would have left it. If you made no such call before, the name was misspelled and this is another ${kind}: nothing was changed, so tell the person, and ask which one they mean.`,
    );

/** A new name, and those that a repeat may find by it. */
export interface Renamed<T extends Named> {
  /** The old name, as `current` says it. */
  readonly from: string;
  readonly to: string;
  readonly among: readonly T[];
}

/**
 * The one a change is about. After a rename its old name finds nothing, so a
 * repeat of the same call finds it by the new one. A first call with the name
 * misspelled, and a new name that is taken, can't be told from that repeat
 * (decision 0051): `foundByNewName` lets the caller tell, and nothing is saved,
 * as `from` isn't the name of the one found.
 */
export function pickRenamed<T extends Named>(
  all: readonly T[],
  wanted: string,
  renamed: Renamed<T> | null,
  kind: "category" | "category group",
): { readonly found: T; readonly foundByNewName: boolean } {
  if (
    renamed !== null &&
    renamed.from !== renamed.to &&
    matching(all, wanted).length === 0 &&
    // One that calls it by another name than its old one is no repeat.
    matching([{ id: "", name: renamed.from }], wanted).length === 1
  ) {
    const [found, another] = matching(renamed.among, renamed.to);
    if (found !== undefined && another === undefined) {
      return { found, foundByNewName: true };
    }
  }
  return { found: pick(all, wanted, kind), foundByNewName: false };
}

export const placedCategorySchema = z.strictObject({
  id: z.string(),
  name: z.string(),
  group: namedSchema,
  income: z.boolean(),
  hidden: z.boolean().describe("Hidden itself, or in a hidden group."),
  hiddenByGroup: z
    .boolean()
    .describe(
      "Its group is hidden, so it is hidden whatever it is itself: tell the person, who may want the group shown.",
    ),
  after: namedSchema
    .nullable()
    .describe("The one before it in its group; null when it is the first."),
  before: namedSchema
    .nullable()
    .describe("The one after it; null when it is the last."),
});

const namedOrNull = (item: Named | undefined): Named | null =>
  item === undefined ? null : { id: item.id, name: item.name };

/** The two an item is between. */
export function neighboursIn(items: readonly Named[], id: string) {
  const place = items.findIndex((item) => item.id === id);
  return {
    after: namedOrNull(items[place - 1]),
    before: namedOrNull(items[place + 1]),
  };
}

/** Where a category stands, from every group. */
export function describePlaced(
  groups: readonly CategoryGroup[],
  id: string,
): z.input<typeof placedCategorySchema> {
  const group = groups.find(({ categories }) =>
    categories.some((item) => item.id === id),
  );
  const category = group?.categories.find((item) => item.id === id);
  if (group === undefined || category === undefined) {
    // The adapter answers only with groups that have it.
    throw new Error("The category isn't in the groups it was changed in");
  }
  return {
    id,
    name: category.name,
    group: { id: group.id, name: group.name },
    income: category.income,
    hidden: category.hidden || group.hidden,
    hiddenByGroup: group.hidden,
    ...neighboursIn(group.categories, id),
  };
}

export const placedGroupSchema = z.strictObject({
  id: z.string(),
  name: z.string(),
  income: z.boolean(),
  hidden: z.boolean(),
  categories: z.int().describe("How many are in it, hidden ones included."),
  after: namedSchema
    .nullable()
    .describe(
      "The group before it, of its kind, spending or income; null when it is the first.",
    ),
  before: namedSchema
    .nullable()
    .describe("The group after it, of its kind; null when it is the last."),
});

/** Where a group stands among those of its kind. */
export function describePlacedGroup(
  groups: readonly CategoryGroup[],
  id: string,
): z.input<typeof placedGroupSchema> {
  const group = groups.find((item) => item.id === id);
  if (group === undefined) {
    throw new Error("The group isn't among those it was changed in");
  }
  const { name, income, hidden, categories } = group;
  return {
    id,
    name,
    income,
    hidden,
    categories: categories.length,
    ...neighboursIn(
      groups.filter((item) => item.income === income),
      id,
    ),
  };
}
