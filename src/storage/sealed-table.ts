// A table whose every row has a seal over all of its columns (row-seal.ts), so
// that no column can be added to one and left out of the seal: what reads and
// writes the rows is made from the one list of columns. A row that isn't as
// this server wrote it is as if it weren't there.
//
// The first column is the row's key. Names of tables and columns, and the
// conditions, are the code's own: only values come from elsewhere, and they go
// in as parameters.

import type { Database, Values } from "./database.js";
import type { RowSealer, Sealable } from "./row-seal.js";

export type SealedRow<Column extends string> = Readonly<
  Record<Column, Sealable>
>;

export interface SealedTable<Column extends string> {
  /** The one row there is, or the first; null when there is none that is whole. */
  one(where: string, values: Values): SealedRow<Column> | null;
  /** Those that are whole. `rest` is what follows FROM and the table. */
  all(rest?: string, values?: Values): readonly SealedRow<Column>[];
  add(row: SealedRow<Column>): void;
  /** Writes the whole row again, by its key. */
  replace(row: SealedRow<Column>): void;
  /** How many went. */
  remove(where: string, values: Values): number;
  /** The ids of the sealing keys its rows have, or those of some of them. */
  keyIds(where?: string): readonly string[];
  /**
   * Seals with the current key whatever another one sealed; how many rows
   * weren't whole, and were left as they were. Inside a transaction.
   */
  resealAll(): number;
}

/** The ids of the sealing keys that a table's rows have. */
export const keyIdsIn = (
  database: Pick<Database, "all">,
  table: string,
  where = "TRUE",
): readonly string[] =>
  database
    .all(`SELECT DISTINCT key_id FROM ${table} WHERE ${where}`)
    .map((row) => String(row.key_id));

export function sealedTable<Column extends string>(
  name: string,
  columns: readonly [Column, ...Column[]],
  {
    database,
    sealer,
  }: { readonly database: Database; readonly sealer: RowSealer },
): SealedTable<Column> {
  const [key] = columns;

  const valuesOf = (row: SealedRow<Column>) =>
    columns.map((column) => row[column]);

  const wholeFrom = (row: Values | undefined): SealedRow<Column> | null => {
    if (row === undefined) return null;
    const values = columns.map((column) => row[column]);
    // No column is a BLOB, in a STRICT table: bytes are kept as text.
    if (values.some((value) => value === undefined || isBytes(value))) {
      return null;
    }
    const { key_id: keyId, mac } = row;
    const seal = {
      keyId: String(keyId),
      mac: isBytes(mac) ? mac : new Uint8Array(),
    };
    return sealer.isWhole(name, values as Sealable[], seal)
      ? (Object.fromEntries(
          columns.map((column) => [column, row[column]]),
        ) as SealedRow<Column>)
      : null;
  };

  const sealed = (row: SealedRow<Column>): Values => {
    const { keyId, mac } = sealer.seal(name, valuesOf(row));
    const own: Values = Object.fromEntries(
      columns.map((column) => [column, row[column]]),
    );
    return { ...own, key_id: keyId, mac };
  };

  const all = [...columns, "key_id", "mac"];
  const insert = `INSERT INTO ${name} (${all.join(", ")})
    VALUES (${all.map((column) => `:${column}`).join(", ")})`;
  const update = `UPDATE ${name}
    SET ${all.map((column) => `${column} = :${column}`).join(", ")}
    WHERE ${key} = :${key}`;
  const replace = (row: SealedRow<Column>) => {
    database.run(update, sealed(row));
  };

  return {
    one: (where, values) =>
      wholeFrom(database.get(`SELECT * FROM ${name} WHERE ${where}`, values)),
    all: (rest = "", values = {}) =>
      database
        .all(`SELECT * FROM ${name} ${rest}`, values)
        .map(wholeFrom)
        .filter((row) => row !== null),
    add(row) {
      database.run(insert, sealed(row));
    },
    replace,
    remove: (where, values) =>
      database.run(`DELETE FROM ${name} WHERE ${where}`, values),
    keyIds: (where) => keyIdsIn(database, name, where),
    resealAll() {
      let broken = 0;
      for (const found of database.all(
        `SELECT * FROM ${name} WHERE key_id <> :current`,
        { current: sealer.currentKeyId },
      )) {
        const row = wholeFrom(found);
        if (row === null) broken += 1;
        else replace(row);
      }
      return broken;
    },
  };
}

const isBytes = (value: unknown): value is Uint8Array =>
  value instanceof Uint8Array;
