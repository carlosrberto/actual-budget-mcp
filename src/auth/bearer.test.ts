import { describe, expect, it } from "vitest";
import { bearerToken } from "./bearer.js";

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
