// The database that a release left, brought up to date by the migrations.

import { copyFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { openDatabase, type Updated } from "../storage/database.js";
import { tempDirs } from "../testing/temp-dir.js";
import { MIGRATIONS } from "./migrations.js";

const newDir = tempDirs("abm-migrations-");
/** A database that the released 0.7.0 made (src/testing/released/). */
const RELEASED = new URL(
  "../testing/released/people-0.7.0.sqlite",
  import.meta.url,
).pathname;

it("updates one that 0.7.0 made, and keeps every row's sealed bytes", () => {
  const path = join(newDir(), "people.sqlite");
  copyFileSync(RELEASED, path);
  // As that release opened it: nothing to update.
  const before = openDatabase(path, MIGRATIONS.slice(0, 1));
  const rows = before.all(
    "SELECT id, sync_id, key_id, sealed, writes FROM people",
  );
  before.close();
  const updates: Updated[] = [];
  const open = () =>
    openDatabase(path, MIGRATIONS, (update) => updates.push(update));
  const db = open();
  expect(updates).toEqual([
    { from: 1, to: MIGRATIONS.length, compacted: true },
  ]);
  expect(db.get("PRAGMA user_version")).toEqual({
    user_version: MIGRATIONS.length,
  });
  expect(
    db.all(
      "SELECT person_id AS id, sync_id, key_id, sealed, writes FROM budgets ORDER BY rowid",
    ),
  ).toEqual(rows.filter(({ sync_id }) => sync_id !== null));
  expect(db.all("SELECT name FROM budgets WHERE name IS NOT NULL")).toEqual([]);
  expect(db.all("SELECT id FROM people")).toHaveLength(rows.length);
  db.close();
  // Made again, without the old table's pages.
  const bytes = readFileSync(path, "latin1");
  expect(bytes).not.toContain("CHECK ((sync_id IS NULL)");
  // Updated once: the next start has nothing to say.
  open().close();
  expect(updates).toHaveLength(1);
});
