// The filters several tools take, with one name and one meaning in all of
// them: only these accounts, categories, category groups or payees, or
// all but these.
//
// - Within one filter any of the values matches, and every filter given
//   must match. `category` and `categoryGroup` choose categories together.
// - `exclude` wins over the rest. A row with no category or payee is
//   never excluded by one.
// - Filters look at a split's parts, as every tool reads them.

import * as z from "zod";
import type {
  Account,
  CategoryGroup,
  Payee,
  Transaction,
} from "../actual/index.js";
import {
  type Kind,
  type Named,
  namedSchema,
  pickAll,
  severalInput,
} from "./named.js";
import { ToolFailure } from "./types.js";

const several = severalInput().optional();

/** The arguments, for a tool to spread in its own. */
export const filterInput = {
  account: several.describe(
    "Only this account, or these: id or exact name, or a list.",
  ),
  category: several.describe(
    "Only this category, or these, named in the same way.",
  ),
  categoryGroup: several.describe(
    "Every category of these groups, added to `category`'s.",
  ),
  payee: several.describe("Only this payee, or these."),
  exclude: z
    .strictObject({
      account: several,
      category: several,
      categoryGroup: several,
      payee: several,
    })
    .optional()
    .describe("All but these, named in the same way."),
};

export type AskedFilters = z.output<
  z.ZodObject<typeof filterInput, z.core.$strict>
>;
type Wanted = Omit<AskedFilters, "exclude">;

const applied = z.array(namedSchema);
const FILTERS = ["account", "category", "categoryGroup", "payee"] as const;

/** What an answer says of them: absent when none was given. */
export const appliedFiltersSchema = z
  .strictObject({
    account: applied.optional(),
    category: applied.optional(),
    categoryGroup: applied.optional(),
    payee: applied.optional(),
    // A record says the same keys once in the schema, not four times.
    exclude: z.partialRecord(z.enum(FILTERS), applied).optional(),
  })
  .optional()
  .describe(
    "Only when there are any: this answer is of these alone, not of the whole budget.",
  );

export type AppliedFilters = NonNullable<z.infer<typeof appliedFiltersSchema>>;

/** What the filters' names are looked up in. */
export interface FilteredBudget {
  readonly accounts: readonly Account[];
  readonly groups: readonly CategoryGroup[];
  readonly payees: readonly Payee[];
}

export interface Filters {
  matches(row: Transaction): boolean;
  /** Undefined when there is no filter, and every row matches. */
  readonly applied: AppliedFilters | undefined;
}

/** One side of the filters, what is asked for or what is excluded. */
interface Found {
  readonly account?: readonly Account[];
  readonly category?: readonly Named[];
  readonly categoryGroup?: readonly CategoryGroup[];
  readonly payee?: readonly Payee[];
}

function find({ accounts, groups, payees }: FilteredBudget, wanted: Wanted) {
  const all = <T extends Named>(
    items: readonly T[],
    names: string | readonly string[] | undefined,
    kind: Kind,
  ) => (names === undefined ? undefined : pickAll(items, names, kind));
  const categories = groups.flatMap((group) => group.categories);
  const found = {
    account: all(accounts, wanted.account, "account"),
    category: all(categories, wanted.category, "category"),
    categoryGroup: all(groups, wanted.categoryGroup, "category group"),
    payee: all(payees, wanted.payee, "payee"),
  };
  return Object.fromEntries(
    Object.entries(found).filter(([, items]) => items !== undefined),
  ) as Found;
}

const idsOf = (items: readonly Named[]) => new Set(items.map(({ id }) => id));

/** The categories chosen, by name or by their group; undefined if neither was. */
function categoryIds(found: Found): ReadonlySet<string> | undefined {
  if (found.category === undefined && found.categoryGroup === undefined) {
    return undefined;
  }
  return idsOf([
    ...(found.category ?? []),
    ...(found.categoryGroup ?? []).flatMap((group) => group.categories),
  ]);
}

/**
 * A thing asked for and excluded would quietly answer nothing, and so
 * would groups with no category, or with every one excluded.
 */
function checkApart(only: Found, not: Found): void {
  const pairs: readonly (readonly [
    readonly Named[] | undefined,
    ReadonlySet<string> | undefined,
  ])[] = [
    [only.account, not.account && idsOf(not.account)],
    [only.payee, not.payee && idsOf(not.payee)],
    [only.categoryGroup, not.categoryGroup && idsOf(not.categoryGroup)],
    [only.category, categoryIds(not)],
  ];
  if (pairs.some(([items, out]) => items?.some(({ id }) => out?.has(id)))) {
    throw new ToolFailure(
      "invalid-request",
      "The same thing is both asked for and in `exclude`.",
    );
  }
  const chosen = categoryIds(only);
  const out = categoryIds(not);
  if (chosen && [...chosen].every((id) => out?.has(id))) {
    throw new ToolFailure(
      "invalid-request",
      "The groups asked for have no category, or none that isn't in `exclude`.",
    );
  }
}

const named = (found: Found) =>
  Object.fromEntries(
    Object.entries(found).map(([key, items]: [string, readonly Named[]]) => [
      key,
      items.map(({ id, name }) => ({ id, name })),
    ]),
  );

/** The filters asked for; a name that matches nothing, or several, fails here. */
export function filtersOf(
  budget: FilteredBudget,
  { exclude = {}, ...wanted }: AskedFilters,
): Filters {
  const only = find(budget, wanted);
  const not = find(budget, exclude);
  checkApart(only, not);
  const isIn = (items: readonly Named[] | undefined) => items && idsOf(items);
  const rules = [
    {
      idOf: (row: Transaction) => row.accountId,
      only: isIn(only.account),
      not: isIn(not.account),
    },
    {
      idOf: (row: Transaction) => row.categoryId,
      only: categoryIds(only),
      not: categoryIds(not),
    },
    {
      idOf: (row: Transaction) => row.payeeId,
      only: isIn(only.payee),
      not: isIn(not.payee),
    },
  ];
  const excluded = Object.keys(not).length > 0;
  return {
    matches: (row) =>
      rules.every(({ idOf, only: wantedIds, not: unwantedIds }) => {
        const id = idOf(row);
        if (id === null) return wantedIds === undefined;
        return wantedIds?.has(id) !== false && unwantedIds?.has(id) !== true;
      }),
    applied:
      Object.keys(only).length === 0 && !excluded
        ? undefined
        : { ...named(only), ...(excluded ? { exclude: named(not) } : {}) },
  };
}
