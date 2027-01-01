// The seal: a credential opens only with its key, whole, and for the very
// row it was sealed to. Each thing it is bound to is changed in turn.

import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { type SealingKey, sealingKeysFrom } from "../storage/key-file.js";
import { createSealer, type SealedTo } from "./seal.js";

const keyOf = (byte: number): SealingKey =>
  sealingKeysFrom(Buffer.alloc(32, byte).toString("base64url"))[0];
const OLD = keyOf(1);
const NEW = keyOf(2);

const TO: SealedTo = {
  id: "u-0123456789abcdef",
  issuer: "https://id.example.test",
  claim: "sub",
  identity: "subject-a",
  serverUrl: "https://actual.example.test",
  syncId: "sync-a",
  writes: false,
  name: null,
};
const CREDENTIAL = {
  apiKey: "actual_invented-key",
  encryptionPassword: "invented password",
};

const sealer = createSealer([OLD], randomBytes);

describe("a sealed credential", () => {
  it("opens as it was, with an encryption password or without", () => {
    expect(sealer.open(TO, sealer.seal(TO, CREDENTIAL))).toEqual(CREDENTIAL);
    const { apiKey } = CREDENTIAL;
    expect(sealer.open(TO, sealer.seal(TO, { apiKey }))).toEqual({ apiKey });
  });

  it("shows nothing of itself, and is never the same twice", () => {
    const one = sealer.seal(TO, CREDENTIAL);
    const two = sealer.seal(TO, CREDENTIAL);
    expect(Buffer.from(one.bytes).toString("latin1")).not.toContain("invented");
    // Not even the nonce: one used twice with a key would open both.
    expect(one.bytes.subarray(0, 12)).not.toEqual(two.bytes.subarray(0, 12));
    expect(one.keyId).toBe(OLD.id);
  });

  // The format, whole: a row sealed by one release opens in the next. The
  // bytes were made apart from this code, with node:crypto and the text of
  // the additional data written out, the format's number first.
  it("is these bytes, for this key, nonce and row", () => {
    const fixed = createSealer([OLD], (size) => Buffer.alloc(size, 2));
    const bytes = Buffer.from(
      "AgICAgICAgICAgICfPSoOSMcpITx9p6pP9O3087quIGd1OMFuOPNkB2CVlNVGnBUHxbTmy5BPLn-VC8MxQe69Z14tEi9Jt3GBlBt-hWX4pXJuHlKDL-pr_YIJc2RUXHl-zQKb14",
      "base64url",
    );
    expect(Buffer.from(fixed.seal(TO, CREDENTIAL).bytes)).toEqual(bytes);
    expect(fixed.open(TO, { keyId: OLD.id, bytes })).toEqual(CREDENTIAL);
  });

  // A named budget's: the same, with 2 first and the name last.
  it("is these bytes for a budget with a name", () => {
    const fixed = createSealer([OLD], (size) => Buffer.alloc(size, 2));
    const named = { ...TO, name: "Home" };
    const bytes = Buffer.from(
      "AgICAgICAgICAgICfPSoOSMcpITx9p6pP9O3087quIGd1OMFuOPNkB2CVlNVGnBUHxbTmy5BPLn-VC8MxQe69Z14tEi9Jt3GBlBt-hWX4pXJuHlKDDrH2FhAVT9MEX99_hTjNE8",
      "base64url",
    );
    expect(Buffer.from(fixed.seal(named, CREDENTIAL).bytes)).toEqual(bytes);
    expect(fixed.open(named, { keyId: OLD.id, bytes })).toEqual(CREDENTIAL);
  });

  it.each([
    ["id", { id: "u-fedcba9876543210" }],
    ["issuer", { issuer: "https://id.example.test/" }],
    ["claim", { claim: "email" }],
    ["identity", { identity: "subject-b" }],
    ["server", { serverUrl: "https://attacker.example.test" }],
    ["budget", { syncId: "sync-b" }],
    ["writes", { writes: true }],
    ["name", { name: "Home" }],
  ] as const)("doesn't open with another %s", (_, change) => {
    const sealed = sealer.seal(TO, CREDENTIAL);
    expect(sealer.open({ ...TO, ...change }, sealed)).toBeNull();
  });

  it.each([
    ["none", null],
    ["another", "Shop"],
    ["one differing in case", "home"],
  ] as const)("sealed with a name, doesn't open with %s", (_, name) => {
    const sealed = sealer.seal({ ...TO, name: "Home" }, CREDENTIAL);
    expect(sealer.open({ ...TO, name }, sealed)).toBeNull();
  });

  it("isn't opened by text moved from one column to the next", () => {
    const sealed = sealer.seal(
      { ...TO, claim: "a", identity: "bc" },
      CREDENTIAL,
    );
    expect(
      sealer.open({ ...TO, claim: "ab", identity: "c" }, sealed),
    ).toBeNull();
  });

  it("doesn't open with any part of it changed or cut off", () => {
    const { keyId, bytes } = sealer.seal(TO, CREDENTIAL);
    for (const at of [0, 11, 12, bytes.length - 17, bytes.length - 1]) {
      const changed = Buffer.from(bytes);
      changed[at] = (changed[at] ?? 0) ^ 1;
      expect(sealer.open(TO, { keyId, bytes: changed })).toBeNull();
    }
    for (const length of [0, 12, 27, 28, bytes.length - 1]) {
      const cut = bytes.subarray(0, length);
      expect(sealer.open(TO, { keyId, bytes: cut })).toBeNull();
    }
  });
});

describe("the sealing keys, in turn", () => {
  it("seal with the first, and open with whichever sealed", () => {
    const sealedBefore = sealer.seal(TO, CREDENTIAL);
    const both = createSealer([NEW, OLD], randomBytes);
    expect(both.currentKeyId).toBe(NEW.id);
    expect(both.open(TO, sealedBefore)).toEqual(CREDENTIAL);
    expect(both.seal(TO, CREDENTIAL).keyId).toBe(NEW.id);
    expect(both.knows(OLD.id)).toBe(true);
  });

  it("don't open what another sealed, even under its name", () => {
    const sealed = sealer.seal(TO, CREDENTIAL);
    const other = createSealer([NEW], randomBytes);
    expect(other.knows(sealed.keyId)).toBe(false);
    expect(other.open(TO, sealed)).toBeNull();
    expect(other.open(TO, { ...sealed, keyId: NEW.id })).toBeNull();
  });
});
