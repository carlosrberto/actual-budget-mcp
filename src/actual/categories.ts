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

import * as api from "@actual-app/api";
import { read } from "./query.js";
import type { Category, CategoryGroup, Payee } from "./types.js";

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

export async function readPayees(): Promise<readonly Payee[]> {
  const payees = await read(() => api.getPayees());
  return payees.map((payee) => ({
    id: payee.id,
    name: payee.name,
    transferAccountId: payee.transfer_acct ?? null,
  }));
}
