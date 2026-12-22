// The tokens mode: one entry's token is that person; everything else is
// a refusal, and a file that can't be used is an outage, not a refusal.

import { describe, expect, it } from "vitest";
import { CHALLENGES, createTokenAuthenticator } from "./tokens.js";
import { hashToken, newToken, type TokenEntry } from "./tokens-file.js";

const tokenA = newToken();
const tokenB = newToken();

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
    const { ask } = setup([entry("user-a", tokenA), entry("user-b", tokenB)]);
    expect(await ask(`Bearer ${tokenA}`)).toEqual({
      kind: "person",
      principalId: "user-a",
    });
    expect(await ask(`Bearer ${tokenB}`)).toEqual({
      kind: "person",
      principalId: "user-b",
    });
  });

  it("refuses an unknown token", async () => {
    const { ask } = setup([entry("user-a", tokenA)]);
    expect(await ask(`Bearer ${tokenB}`)).toEqual({
      kind: "refused",
      code: "unknown-token",
      challenge: CHALLENGES.badToken,
    });
  });

  it("refuses everyone when there are no tokens", async () => {
    const { ask } = setup([]);
    expect(await ask(`Bearer ${tokenA}`)).toMatchObject({ kind: "refused" });
  });

  it("refuses a token that is two people's, or one person's twice", async () => {
    for (const other of ["user-b", "user-a"]) {
      const { ask } = setup([entry("user-a", tokenA), entry(other, tokenA)]);
      expect(await ask(`Bearer ${tokenA}`)).toMatchObject({
        kind: "refused",
        code: "ambiguous-token",
      });
    }
  });

  it("refuses no token without an error code, and never opens the file", async () => {
    const { ask, reads } = setup([entry("user-a", tokenA)]);
    expect(await ask()).toEqual({
      kind: "refused",
      code: "no-token",
      challenge: CHALLENGES.noToken,
    });
    // Written out: what clients are sent mustn't change unnoticed.
    expect(CHALLENGES).toEqual({
      noToken: 'Bearer realm="actual-budget-mcp"',
      badToken:
        'Bearer realm="actual-budget-mcp", error="invalid_token", error_description="The access token is malformed, unknown or revoked"',
    });
    expect(reads()).toBe(0);
  });

  it("refuses a malformed one, or two headers, and never opens the file", async () => {
    const { ask, reads } = setup([entry("user-a", tokenA)]);
    const malformed = {
      kind: "refused",
      code: "malformed-token",
      challenge: CHALLENGES.badToken,
    };
    expect(await ask(tokenA)).toEqual(malformed);
    expect(await ask("Bearer nonsense")).toEqual(malformed);
    expect(await ask(`Bearer ${tokenA}x`)).toEqual(malformed);
    expect(await ask(`Bearer ${tokenA}`, `Bearer ${tokenB}`)).toEqual(
      malformed,
    );
    expect(reads()).toBe(0);
  });

  it("doesn't take the hash in the file for the token", async () => {
    const { ask } = setup([entry("user-a", tokenA)]);
    expect(await ask(`Bearer ${entry("user-a", tokenA).sha256}`)).toMatchObject(
      {
        kind: "refused",
      },
    );
  });

  it("reads the entries again each time, so a revoked token stops at once", async () => {
    const entries = [entry("user-a", tokenA), entry("user-b", tokenB)];
    const { ask } = setup(entries);
    expect(await ask(`Bearer ${tokenA}`)).toMatchObject({ kind: "person" });
    entries.shift();
    expect(await ask(`Bearer ${tokenA}`)).toMatchObject({ kind: "refused" });
  });

  it("is unavailable, not a refusal, when the file can't be used", async () => {
    const authenticator = createTokenAuthenticator(() =>
      Promise.reject(new Error("ENOENT")),
    );
    expect(
      await authenticator.authenticate({ authorization: [`Bearer ${tokenA}`] }),
    ).toEqual({ kind: "unavailable", code: "tokens-file-unusable" });
  });
});
