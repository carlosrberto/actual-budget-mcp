import { describe, expect, it } from "vitest";
import {
  formatTokensFile,
  hashToken,
  isToken,
  newToken,
  parseTokensFile,
  type TokenEntry,
  tokenId,
} from "./tokens-file.js";

const entry = (change: Partial<TokenEntry> = {}): TokenEntry => ({
  principal: "user-a",
  name: "laptop",
  sha256: "a".repeat(64),
  createdAt: "2026-12-21T10:00:00.000Z",
  ...change,
});

function refusal(text: string): string {
  try {
    parseTokensFile(text);
  } catch (thrown) {
    return (thrown as Error).message;
  }
  throw new Error("expected a refusal");
}

describe("a new token", () => {
  it("is 32 random bytes with a prefix, and its shape is recognised", () => {
    const token = newToken(() => Buffer.alloc(32, 7));
    expect(token).toBe(`abm_${Buffer.alloc(32, 7).toString("base64url")}`);
    expect(isToken(token)).toBe(true);
    expect(newToken()).not.toBe(newToken());
  });

  it("hashes to its SHA-256", () => {
    // printf abc | shasum -a 256
    expect(hashToken("abc").toString("hex")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });
});

describe("parseTokensFile", () => {
  it("reads back what formatTokensFile wrote", () => {
    const entries = [
      entry(),
      entry({ principal: "user-b", sha256: "b".repeat(64) }),
    ];
    expect(parseTokensFile(formatTokensFile(entries))).toEqual(entries);
    expect(parseTokensFile(formatTokensFile([]))).toEqual([]);
  });

  it("names a token by the start of its hash", () => {
    expect(tokenId(entry())).toBe("a".repeat(12));
  });

  it("refuses one hash twice, whoever it is for", () => {
    const text = formatTokensFile([
      entry(),
      entry({ principal: "user-c", sha256: "c".repeat(64) }),
      entry({ principal: "user-b" }),
    ]);
    expect(refusal(text)).toMatch(/tokens\[0\] and tokens\[2\] are the same/);
  });

  it.each([
    ["not JSON", "abm_secret"],
    ["no list", "{}"],
    ["a list alone", "[]"],
    ["another field beside the list", '{"tokens":[],"extra":1}'],
    ["an entry that is no object", '{"tokens":["abm_secret"]}'],
  ])("refuses %s, quoting nothing", (_what, text) => {
    expect(refusal(text)).not.toContain("abm_secret");
  });

  it.each([
    ["principal", "User A"],
    ["name", ""],
    ["name", "two\nlines"],
    ["name", "\u001b[31mred"],
    ["sha256", "A".repeat(64)],
    ["sha256", "abm_secret"],
    ["createdAt", "yesterday"],
  ])("refuses a malformed %s, naming it, not its value", (field, value) => {
    const message = refusal(
      JSON.stringify({ tokens: [{ ...entry(), [field]: value }] }),
    );
    expect(message).toBe(`tokens[0].${field} is missing or malformed.`);
  });

  it("refuses a field it doesn't know, without repeating it", () => {
    const message = refusal(
      JSON.stringify({ tokens: [{ ...entry(), abm_secret: "x" }] }),
    );
    expect(message).toMatch(/A token itself is never in this file/);
    expect(message).not.toContain("abm_secret");
  });
});
