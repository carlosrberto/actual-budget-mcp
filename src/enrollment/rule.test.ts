// What claims say of someone: one person or nobody, by the rule.

import { describe, expect, it } from "vitest";
import { type Judged, judge } from "./rule.js";

const IDENTITY = { issuer: "https://id.example.test", claim: ["sub"] };
const RULE = {
  claim: ["groups"],
  allowed: ["budgets", "x"],
  admins: ["admins"],
};

const visitorOf = (judged: Judged) => {
  if (judged.kind !== "visitor") throw new Error(judged.code);
  return judged.visitor;
};
const visitor = (claims: Record<string, unknown>, rule = RULE) =>
  visitorOf(judge({ sub: "subject-a", ...claims }, IDENTITY, rule));

describe("who they are", () => {
  it("is the oidc mode's claim, by its one name", () => {
    expect(visitor({}).who).toEqual({
      issuer: IDENTITY.issuer,
      claim: "sub",
      identity: "subject-a",
    });
    const inside = judge(
      { up: { id: "a" } },
      { ...IDENTITY, claim: ["up", "id"] },
      RULE,
    );
    expect(visitorOf(inside).who).toMatchObject({
      claim: "/up/id",
      identity: "a",
    });
  });

  it.each([
    [["sub"], { sub: "half\ud800" }, "identity-not-plain-text"],
    [["sub"], { sub: "two\nlines" }, "identity-not-plain-text"],
    [["sub"], { sub: "x".repeat(513) }, "identity-not-plain-text"],
    [["groups"], { groups: ["one"] }, "identity-is-a-list"],
    [["groups"], { groups: [] }, "identity-is-a-list"],
    [["sub"], {}, "claim-missing"],
    [["sub"], { sub: "" }, "claim-missing"],
    [["sub"], { sub: ["a"] }, "claim-missing"],
    [["email"], { email: "a@example.com" }, "email-not-verified"],
    [
      ["email"],
      { email: "a@example.com", email_verified: "true" },
      "email-not-verified",
    ],
  ])("is refused by %j in %j", (claim, claims, code) => {
    expect(judge(claims, { ...IDENTITY, claim }, RULE)).toEqual({
      kind: "refused",
      code,
    });
  });
});

describe("what they may", () => {
  it.each([
    [["budgets"], true, false],
    [["other", "x"], true, false],
    [["admins"], false, true],
    [["budgets", "admins"], true, true],
    ["budgets", true, false],
    [[], false, false],
    [["Budgets", "budgets "], false, false],
    ["budgets,admins", false, false],
    [undefined, false, false],
    [{ budgets: true }, false, false],
    [["budgets", 1], false, false],
  ])("with %j", (groups, mayEnroll, isAdmin) => {
    expect(visitor({ groups })).toMatchObject({ mayEnroll, isAdmin });
  });

  it("counts an address only when it is verified", () => {
    const rule = {
      claim: ["email"],
      allowed: ["a@example.com"],
      admins: ["b"],
    };
    const email = "a@example.com";
    expect(visitor({ email }, rule).mayEnroll).toBe(false);
    expect(visitor({ email, email_verified: true }, rule).mayEnroll).toBe(true);
  });
});

describe("what to call them", () => {
  it.each([
    [{ name: "User A", email: "a@example.com" }, "User A"],
    [{ name: " ", preferred_username: "user-a" }, "user-a"],
    [{ name: 1, email: "a@example.com" }, "a@example.com"],
    [{}, ""],
    [{ name: "a\u202eb\nc\u0000" }, "abc"],
    [{ name: "é".repeat(150) }, "é".repeat(100)],
  ])("of %j", (claims, label) => {
    expect(visitor(claims).label).toBe(label);
  });
});
