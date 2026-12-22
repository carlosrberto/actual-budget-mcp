// The claim that says who a token is of: named by its name or a JSON
// Pointer, and taken only as text, or as a list of texts where a list can
// be. Whose it is here is directory.test.ts's.

import { describe, expect, it } from "vitest";
import { claimName, claimPath, claimValueOf } from "./claim.js";

describe("claimPath", () => {
  it.each([
    ["sub", ["sub"]],
    [
      "https://example.com/claims/user.name",
      ["https://example.com/claims/user.name"],
    ],
    ["/federated_claims/user_id", ["federated_claims", "user_id"]],
    ["/a~1b/c~0d~01", ["a/b", "c~d~1"]],
  ])("reads %s", (text, path) => {
    expect(claimPath(text)).toEqual(path);
  });

  it.each(["", " sub", "sub ", "/", "/a/", "//a", "/a~2b", "/a~"])(
    "refuses %j",
    (text) => {
      expect(claimPath(text)).toBeNull();
    },
  );
});

describe("claimName", () => {
  it.each([
    [["sub"], "sub"],
    [["https://example.com/user.name"], "https://example.com/user.name"],
    [["up", "id"], "/up/id"],
    [["a/b", "c~d~1"], "/a~1b/c~0d~01"],
    // As a name it would read as a pointer to another claim.
    [["/sub"], "/~1sub"],
  ])("is the path %j as one text, that reads back as it", (path, name) => {
    expect(claimName(path)).toBe(name);
    expect(claimPath(name)).toEqual(path);
  });

  it("is the same however the claim was typed", () => {
    expect(claimName(claimPath("/sub") ?? [])).toBe("sub");
  });
});

describe("claimValueOf", () => {
  const by = (path: string[], claims: Record<string, unknown>) =>
    claimValueOf(claims, path);
  const value = (said: string | string[]) => ({ kind: "value", value: said });
  const forbidden = (code: string) => ({ kind: "forbidden", code });

  it("is the claim's text as it is, inside another claim too", () => {
    expect(by(["sub"], { sub: " Subject-a" })).toEqual(value(" Subject-a"));
    expect(by(["up", "id"], { sub: "x", up: { id: "subject-b" } })).toEqual(
      value("subject-b"),
    );
  });

  it("keeps a list a list, even of one", () => {
    expect(by(["groups"], { groups: ["a", "b"] })).toEqual(value(["a", "b"]));
    expect(by(["groups"], { groups: ["a"] })).toEqual(value(["a"]));
    expect(by(["groups"], { groups: "a" })).toEqual(value("a"));
  });

  it.each([
    [["sub"], {}],
    [["sub"], { sub: null }],
    [["sub"], { sub: 7 }],
    [["sub"], { sub: { value: "subject-a" } }],
    [["sub"], { sub: ["subject-a"] }],
    [["email"], { email: ["a@example.com"], email_verified: true }],
    [["up", "sub"], { up: { sub: ["subject-a"] } }],
    [
      ["up", "email"],
      { up: { email: ["a@example.com"], email_verified: true } },
    ],
    [["groups"], { groups: ["subject-a", 7] }],
    [["up", "id"], { up: "subject-a" }],
    [["up", "id"], { up: null }],
    [["up", "0"], { up: ["subject-a"] }],
    [["toString", "name"], {}],
    [["constructor", "name"], {}],
  ])("refuses the claim at %j of %j, which isn't text", (path, claims) => {
    expect(by(path, claims)).toEqual(forbidden("claim-missing"));
  });

  it("takes an email only when the provider says it is verified", () => {
    const email = "a@example.com";
    expect(by(["email"], { email, email_verified: true })).toEqual(
      value(email),
    );
    for (const email_verified of [false, undefined, "true", 1]) {
      expect(by(["email"], { email, email_verified })).toEqual(
        forbidden("email-not-verified"),
      );
    }
  });

  it("asks the same of an email inside another claim, of what is next to it", () => {
    const email = "a@example.com";
    const inside = (up: object, email_verified?: boolean) =>
      by(["up", "email"], { up, email_verified });
    expect(inside({ email, email_verified: true })).toEqual(value(email));
    expect(inside({ email }, true)).toEqual(forbidden("email-not-verified"));
  });
});
