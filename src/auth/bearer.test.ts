import { describe, expect, it } from "vitest";
import { bearerChallenges, bearerToken } from "./bearer.js";

describe("bearerToken", () => {
  it.each([["Bearer abc_-.~+/12=="], ["bearer abc_-.~+/12=="]])(
    "reads %s, the scheme in any case",
    (value) => {
      expect(bearerToken({ authorization: [value] })).toEqual({
        kind: "token",
        token: "abc_-.~+/12==",
      });
    },
  );

  it.each([[undefined], [[]], [[""]], [[" "]]])(
    "finds none in %j",
    (authorization) => {
      expect(bearerToken({ authorization })).toEqual({ kind: "none" });
    },
  );

  it.each([
    [["Basic YTpi"]],
    [["Bearer"]],
    [["Bearer a b"]],
    [["Bearer a, Bearer b"]],
    [["abc"]],
  ])("calls %j malformed", (authorization) => {
    expect(bearerToken({ authorization })).toEqual({ kind: "malformed" });
  });

  it("never picks between two headers, even equal ones", () => {
    expect(bearerToken({ authorization: ["Bearer a", "Bearer a"] })).toEqual({
      kind: "malformed",
    });
  });
});

describe("bearerChallenges", () => {
  it("names an error only when there was a token, and what the mode adds in both", () => {
    expect(bearerChallenges("It is wrong", { scope: "a b" })).toEqual({
      noToken: 'Bearer realm="actual-budget-mcp", scope="a b"',
      badToken:
        'Bearer realm="actual-budget-mcp", error="invalid_token", error_description="It is wrong", scope="a b"',
    });
  });
});
