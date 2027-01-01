// A seal on a row that lets someone in (decision 0054): a MAC over the
// table's name and every column that matters, by a key derived from the
// sealing key. Nothing in such a row is secret, as what
// `enrollment/seal.ts` seals is; but whoever can write to the database, and
// hasn't the sealing key, must not be able to add one, or to change whose it
// is.
//
// What it can't tell: that a row was removed, or that an older whole row was
// put back. Neither could `enrollment/seal.ts` (decision 0021).
//
// From node:crypto's documentation (26): `hkdfSync` takes an empty salt, and
// `timingSafeEqual` throws for two lengths, so the length is compared first.

import { createHmac, hkdfSync, timingSafeEqual } from "node:crypto";
import type { SealingKey } from "./key-file.js";

/** A column's value, as it is sealed. */
export type Sealable = string | number | null;

/** The two columns a sealed row has besides its own. */
export interface RowSeal {
  /** Which sealing key. */
  readonly keyId: string;
  readonly mac: Uint8Array;
}

export interface RowSealer {
  /** The key new rows are sealed with. */
  readonly currentKeyId: string;
  /** Whether it has this key: a row sealed with another can't be told whole. */
  knows(keyId: string): boolean;
  /** `values` are the row's columns, always all of them and in one order. */
  seal(table: string, values: readonly Sealable[]): RowSeal;
  /** Whether the row is as this server wrote it. */
  isWhole(table: string, values: readonly Sealable[], seal: RowSeal): boolean;
}

/** Says what the derived key is for, so that it is no other use's key. */
const PURPOSE = "actual-budget-mcp/row-seal/1";
const KEY_BYTES = 32;

/** As text in one form only: a list, so no two rows can read alike. */
const textOf = (table: string, values: readonly Sealable[]) =>
  JSON.stringify([table, ...values]);

/** The first key seals; each knows what it sealed. */
export function createRowSealer(
  keys: readonly [SealingKey, ...SealingKey[]],
): RowSealer {
  const [current] = keys;
  const byId = new Map(
    keys.map(({ id, bytes }) => [
      id,
      Buffer.from(hkdfSync("sha256", bytes, "", PURPOSE, KEY_BYTES)),
    ]),
  );
  const macOf = (key: Buffer, table: string, values: readonly Sealable[]) =>
    createHmac("sha256", key).update(textOf(table, values), "utf8").digest();
  return {
    currentKeyId: current.id,
    knows: (keyId) => byId.has(keyId),
    seal(table, values) {
      const key = byId.get(current.id);
      if (key === undefined) throw new Error("no current key");
      return { keyId: current.id, mac: macOf(key, table, values) };
    },
    isWhole(table, values, { keyId, mac }) {
      const key = byId.get(keyId);
      if (key === undefined) return false;
      const expected = macOf(key, table, values);
      return mac.length === expected.length && timingSafeEqual(mac, expected);
    },
  };
}
