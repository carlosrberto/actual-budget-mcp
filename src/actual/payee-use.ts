// What a payee has that merging it moves or loses. Reads only.
//
// Read in @actual-app/api 26.12.0 (loot-core, in dist/index.js), and relied on
// here:
// - A merged payee's transactions keep its id. `payee_mapping` says which one
//   took them, and AQL's `transactions` reads the payee through it, so a filter
//   by the other's id finds them.
// - The parts of a split have a payee each, and so has the whole. The parts are
//   what `splits: "inline"` reads, as search_transactions does.
// - Whether a payee is a favorite, and whether Actual learns categories from it
//   (`learn_categories`), are fields of its own row. The places it was paid at
//   are rows of `payee_locations`.

import * as api from "@actual-app/api";
import { integerData, read, rowsData } from "./query.js";
import type { PayeeUse } from "./types.js";

const count = async (query: ReturnType<typeof api.q>): Promise<number> =>
  integerData(
    await read(() => api.aqlQuery(query.calculate({ $count: "$id" }))),
  );

/** What each of these has; one that isn't there has nothing. */
export async function readPayeeUse(
  ids: readonly string[],
): Promise<readonly PayeeUse[]> {
  const rows = rowsData(
    await read(() =>
      api.aqlQuery(
        api.q("payees").select(["id", "favorite", "learn_categories"]),
      ),
    ),
  );
  const found = new Map(rows.map((row) => [row.id, row]));
  const uses: PayeeUse[] = [];
  for (const id of ids) {
    const row = found.get(id);
    const paid = api.q("transactions").filter({ payee: id });
    uses.push({
      id,
      transactions: await count(paid.options({ splits: "inline" })),
      splits: await count(
        paid.filter({ is_parent: true }).options({ splits: "none" }),
      ),
      favorite: row?.favorite === true,
      learnsCategories: row?.learn_categories === true,
      locations: await count(api.q("payee_locations").filter({ payee_id: id })),
    });
  }
  return uses;
}
