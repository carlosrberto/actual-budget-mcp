// The sealing keys' file: one a line, the first first, and nothing taken
// that isn't exactly a key.

import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { KeyFileError, newSealingKey, sealingKeysFrom } from "./key-file.js";

const A = Buffer.alloc(32, 1).toString("base64url");
const B = Buffer.alloc(32, 2).toString("base64url");

describe("the sealing keys", () => {
  it("are read in the file's order, each named by its hash", () => {
    const keys = sealingKeysFrom(`${B}\n\n${A}\r\n`);
    expect(keys.map(({ bytes }) => bytes[0])).toEqual([2, 1]);
    // SHA-256 of 32 bytes of 1, its first 8 bytes.
    expect(keys[1]?.id).toBe("72cd6e8422c407fb");
    expect(keys[0].id).not.toBe(keys[1]?.id);
  });

  it("can be a new one, never the same", () => {
    const [one, two] = [newSealingKey(randomBytes), newSealingKey(randomBytes)];
    expect(one).not.toBe(two);
    expect(sealingKeysFrom(`${one}\n`)[0].bytes).toHaveLength(32);
  });

  it.each([
    ["nothing", ""],
    ["only empty lines", "\n \n"],
    ["a short key", Buffer.alloc(31, 1).toString("base64url")],
    ["a long key", Buffer.alloc(33, 1).toString("base64url")],
    ["padding", `${A}=`],
    ["base64 that isn't base64url", Buffer.alloc(32, 255).toString("base64")],
    // The last character has two bits that no byte uses.
    ["a key written another way", `${A.slice(0, -1)}F`],
    ["two keys on a line", `${A} ${B}`],
    ["a comment", `# the key\n${A}`],
    ["the same key twice", `${A}\n${B}\n${A}`],
  ])("refuses %s, quoting nothing", (_, text) => {
    let thrown: unknown;
    try {
      sealingKeysFrom(text);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(KeyFileError);
    expect((thrown as Error).message).not.toContain(A.slice(0, 12));
  });
});
