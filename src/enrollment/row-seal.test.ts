// What a row's seal tells, and what it doesn't let pass.

import { describe, expect, it } from "vitest";
import { sealingKeysFrom } from "./key-file.js";
import { createRowSealer } from "./row-seal.js";

const sealerOf = (...bytes: number[]) =>
  createRowSealer(
    sealingKeysFrom(
      bytes
        .map((byte) => Buffer.alloc(32, byte).toString("base64url"))
        .join("\n"),
    ),
  );

const ROW = ["id-1", "person-a", 1_700_000_000, null] as const;

describe("a row's seal", () => {
  const sealer = sealerOf(1);
  const seal = sealer.seal("things", ROW);

  it("knows the row it was made for", () => {
    expect(sealer.isWhole("things", ROW, seal)).toBe(true);
  });

  it.each([
    ["another person", "things", ["id-1", "person-b", 1_700_000_000, null]],
    ["another time", "things", ["id-1", "person-a", 1_700_000_001, null]],
    ["a null filled in", "things", ["id-1", "person-a", 1_700_000_000, 0]],
    ["a number as text", "things", ["id-1", "person-a", "1700000000", null]],
    ["a column less", "things", ["id-1", "person-a", 1_700_000_000]],
    ["two columns as one", "things", ['id-1","person-a', 1_700_000_000, null]],
    ["another table", "others", ROW],
  ])("doesn't know %s", (_what, table, values) => {
    expect(sealer.isWhole(table, values, seal)).toBe(false);
  });

  it("takes no part of a MAC, none at all, or another key's name", () => {
    const with_ = (change: Partial<typeof seal>) =>
      sealer.isWhole("things", ROW, { ...seal, ...change });
    expect(with_({ mac: seal.mac.subarray(0, 16) })).toBe(false);
    expect(with_({ mac: new Uint8Array() })).toBe(false);
    expect(with_({ mac: new Uint8Array(32) })).toBe(false);
    expect(with_({ keyId: "0000000000000000" })).toBe(false);
  });

  it("is another with another sealing key, and never the sealing key's own MAC", () => {
    expect(sealerOf(2).isWhole("things", ROW, seal)).toBe(false);
    expect(
      sealerOf(2).isWhole("things", ROW, {
        ...seal,
        keyId: sealerOf(2).currentKeyId,
      }),
    ).toBe(false);
  });

  it("is still known once a new key seals, until the old one's line goes", () => {
    const both = sealerOf(2, 1);
    expect(both.isWhole("things", ROW, seal)).toBe(true);
    const again = both.seal("things", ROW);
    expect(again.keyId).toBe(both.currentKeyId);
    expect(again.keyId).not.toBe(seal.keyId);
    expect(sealerOf(2).isWhole("things", ROW, again)).toBe(true);
  });
});
