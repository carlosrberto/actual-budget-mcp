// The budget's category groups with their categories, and its payees.
//
// Read in @actual-app/api 26.12.0 (loot-core's src/server/, in
// dist/index.js): `getCategoryGroups()` without `hidden` answers every
// group and category not deleted, hidden ones too, in the app's order
// (income last, then `sort_order`); being income is each category's own
// flag, which can differ from its group's (`api/category-groups-get`,
// `execCategoryGroupsWithCategories`). `getPayees()` answers the payees
// not deleted, by name, then one per account for transfers, named as
// the account (`db.getPayees`). Neither writes.
//
// A deleted category stays as a row marked `tombstone`, with its name and its
// group, and so does a deleted group, until the budget's sync is reset
// (`resetSync`): a query sees them only `withDead()`.

import * as api from "@actual-app/api";
import { idOrNull, read, rowsData } from "./query.js";
import type {
  Category,
  CategoryGroup,
  DeletedCategory,
  DeletedCategoryGroup,
  DeletedPayee,
  Payee,
} from "./types.js";

/** A category as Actual's API gives it, whatever else came with it. */
export function toCategory(row: {
  id: string;
  name: string;
  is_income?: boolean | undefined;
  hidden?: boolean | undefined;
}): Category {
  return {
    id: row.id,
    name: row.name,
    income: row.is_income === true,
    hidden: row.hidden === true,
  };
}

export async function readCategoryGroups(): Promise<readonly CategoryGroup[]> {
  const groups = await read(() => api.getCategoryGroups());
  return groups.map((group) => ({
    ...toCategory(group),
    categories: (group.categories ?? []).map(toCategory),
  }));
}

/** The rows marked as deleted, each with its name and these fields. */
async function readDeleted(
  table: string,
  more: readonly string[] = [],
  only: Record<string, unknown> = {},
) {
  const rows = rowsData(
    await read(() =>
      api.aqlQuery(
        api
          .q(table)
          .filter({ tombstone: true, ...only })
          .withDead()
          .select(["id", "name", ...more]),
      ),
    ),
  );
  return rows.map(({ id, name, ...fields }) => ({
    ...fields,
    id: String(id),
    name: typeof name === "string" ? name : "",
  }));
}

export async function readDeletedCategories(): Promise<
  readonly DeletedCategory[]
> {
  const rows: Record<string, unknown>[] = await readDeleted("categories", [
    "group",
  ]);
  return rows.map(({ id, name, group }) => ({
    id: String(id),
    name: String(name),
    groupId: idOrNull(group),
  }));
}

export async function readDeletedCategoryGroups(): Promise<
  readonly DeletedCategoryGroup[]
> {
  const rows = await readDeleted("category_groups");
  return rows.map(({ id, name }) => ({ id, name }));
}

/**
 * What finds the row with this id, or those with this name in any case.
 *
 * Read in Actual's query compiler: it escapes a text, but puts an id in the SQL
 * as it is, so only what can be one is asked for. A text that starts with `$`
 * is a field unless escaped, and one that starts with `:` a parameter, always:
 * a name like that isn't looked for, and so isn't found.
 */
function namedAs(wanted: string): Record<string, unknown>[] {
  const names = new Set([wanted, wanted.trim()].map((it) => it.toLowerCase()));
  return [
    ...(/^[\w-]+$/.test(wanted) ? [{ id: wanted }] : []),
    ...[...names]
      .filter((name) => !name.startsWith(":"))
      .map((name) => ({
        name: { $transform: "$lower", $eq: name.replaceAll("$", "\\$") },
      })),
  ];
}

/** The deleted payees with these ids or names: there may be years of others. */
export async function readDeletedPayees(
  wanted: readonly string[],
): Promise<readonly DeletedPayee[]> {
  const any = wanted.flatMap(namedAs);
  // Of no condition, Actual would make no filter, and answer them all.
  return any.length === 0 ? [] : readDeleted("payees", [], { $or: any });
}

export async function readPayees(): Promise<readonly Payee[]> {
  const payees = await read(() => api.getPayees());
  return payees.map((payee) => ({
    id: payee.id,
    name: payee.name,
    transferAccountId: payee.transfer_acct ?? null,
  }));
}
