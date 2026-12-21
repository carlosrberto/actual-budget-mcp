// The tokens mode: one entry's token is that person; everything else is
// a refusal, and a file that can't be used is an outage, not a refusal.

import { describe, expect, it } from "vitest";
import { CHALLENGE_BAD_TOKEN, CHALLENGE_NO_TOKEN } from "./bearer.js";
import { createTokenAuthenticator } from "./tokens.js";
import { hashToken, newToken, type TokenEntry } from "./tokens-file.js";

const anas = newToken();
const bens = newToken();

const entry = (principal: string, token: string): TokenEntry => ({
  principal,
  name: "test",
  sha256: hashToken(token).toString("hex"),
  createdAt: "2026-12-21T10:00:00Z",
});

function setup(entries: TokenEntry[]) {
  let reads = 0;
  const authenticator = createTokenAuthenticator(async () => {
    reads += 1;
    return entries;
  });
  return {
    ask: (...authorization: string[]) =>
      authenticator.authenticate({ authorization }),
    reads: () => reads,
  };
}

describe("the tokens mode", () => {
  it("knows each person by their own token", async () => {
    const { ask } = setup([entry("ana", anas), entry("ben", bens)]);
    expect(await ask(`Bearer ${anas}`)).toEqual({
      kind: "person",
      principalId: "ana",
    });
    expect(await ask(`Bearer ${bens}`)).toEqual({
      kind: "person",
      principalId: "ben",
    });
  });

  it("refuses an unknown token", async () => {
    const { ask } = setup([entry("ana", anas)]);
    expect(await ask(`Bearer ${bens}`)).toEqual({
      kind: "refused",
      code: "unknown-token",
      challenge: CHALLENGE_BAD_TOKEN,
    });
  });

  it("refuses everyone when there are no tokens", async () => {
    const { ask } = setup([]);
    expect(await ask(`Bearer ${anas}`)).toMatchObject({ kind: "refused" });
  });

  it("refuses a token that is two people's, or one person's twice", async () => {
    for (const other of ["ben", "ana"]) {
      const { ask } = setup([entry("ana", anas), entry(other, anas)]);
      expect(await ask(`Bearer ${anas}`)).toMatchObject({
        kind: "refused",
        code: "ambiguous-token",
      });
    }
  });

  it("refuses no token without an error code, and never opens the file", async () => {
    const { ask, reads } = setup([entry("ana", anas)]);
    expect(await ask()).toEqual({
      kind: "refused",
      code: "no-token",
      challenge: CHALLENGE_NO_TOKEN,
    });
    expect(CHALLENGE_NO_TOKEN).not.toContain("error");
    expect(reads()).toBe(0);
  });

  it("refuses a malformed one, or two headers, and never opens the file", async () => {
    const { ask, reads } = setup([entry("ana", anas)]);
    const malformed = {
      kind: "refused",
      code: "malformed-token",
      challenge: CHALLENGE_BAD_TOKEN,
    };
    expect(await ask(anas)).toEqual(malformed);
    expect(await ask("Bearer nonsense")).toEqual(malformed);
    expect(await ask(`Bearer ${anas}x`)).toEqual(malformed);
    expect(await ask(`Bearer ${anas}`, `Bearer ${bens}`)).toEqual(malformed);
    expect(reads()).toBe(0);
  });

  it("doesn't take the hash in the file for the token", async () => {
    const { ask } = setup([entry("ana", anas)]);
    expect(await ask(`Bearer ${entry("ana", anas).sha256}`)).toMatchObject({
      kind: "refused",
    });
  });

  it("reads the entries again each time, so a revoked token stops at once", async () => {
    const entries = [entry("ana", anas), entry("ben", bens)];
    const { ask } = setup(entries);
    expect(await ask(`Bearer ${anas}`)).toMatchObject({ kind: "person" });
    entries.shift();
    expect(await ask(`Bearer ${anas}`)).toMatchObject({ kind: "refused" });
  });

  it("is unavailable, not a refusal, when the file can't be used", async () => {
    const authenticator = createTokenAuthenticator(() =>
      Promise.reject(new Error("ENOENT")),
    );
    expect(
      await authenticator.authenticate({ authorization: [`Bearer ${anas}`] }),
    ).toEqual({ kind: "unavailable", code: "tokens-file-unusable" });
  });
});
