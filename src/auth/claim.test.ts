// The claim that says who a token is for: named by its name or a JSON
// Pointer, matched exactly, and refused when it fits nobody or two.

import { describe, expect, it } from "vitest";
import { claimPath, personOf } from "./claim.js";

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

describe("personOf", () => {
  const people = new Map([
    ["subject-a", "user-a"],
    ["subject-b", "user-b"],
    ["a@example.com", "user-a"],
  ]);
  const by = (path: string[], claims: Record<string, unknown>) =>
    personOf(claims, path, people);
  const person = (principalId: string) => ({ kind: "person", principalId });
  const forbidden = (code: string) => ({ kind: "forbidden", code });

  it("knows each person by their own value, inside another claim too", () => {
    expect(by(["sub"], { sub: "subject-a" })).toEqual(person("user-a"));
    expect(by(["sub"], { sub: "subject-b" })).toEqual(person("user-b"));
    expect(by(["up", "id"], { sub: "x", up: { id: "subject-b" } })).toEqual(
      person("user-b"),
    );
  });

  it.each([
    "subject-c",
    "Subject-a",
    "subject-a ",
    "subject",
    "user-a",
    "",
    "__proto__",
    "constructor",
  ])("refuses %j, who isn't listed", (sub) => {
    expect(by(["sub"], { sub })).toEqual(forbidden("unknown-identity"));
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

  it("matches any value of a list, and only one person", () => {
    const groups = (...values: string[]) => by(["groups"], { groups: values });
    expect(groups("others", "subject-b")).toEqual(person("user-b"));
    expect(groups("subject-b", "subject-b")).toEqual(person("user-b"));
    expect(groups("others")).toEqual(forbidden("unknown-identity"));
    expect(groups()).toEqual(forbidden("unknown-identity"));
    expect(groups("subject-a", "subject-b")).toEqual(
      forbidden("ambiguous-identity"),
    );
  });

  it("takes an email only when the provider says it is verified", () => {
    const email = "a@example.com";
    expect(by(["email"], { email, email_verified: true })).toEqual(
      person("user-a"),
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
    expect(inside({ email, email_verified: true })).toEqual(person("user-a"));
    expect(inside({ email }, true)).toEqual(forbidden("email-not-verified"));
  });
});
