import { describe, expect, it } from "vitest";
import { ActualError, actualCodeOf, toOpenError } from "./errors.js";

describe("toOpenError", () => {
  it.each([
    ["invalid-password", "auth-failed"],
    ["token-expired", "auth-failed"],
    ["network-failure", "network-failure"],
    ["too-many-requests", "rate-limited"],
    ["budget-not-found", "budget-not-found"],
    ["missing-key", "encryption-failed"],
    ["decrypt-failure", "encryption-failed"],
    ["something-new", "actual-error"],
  ])("maps Actual's %s to %s", (actualCode, code) => {
    const thrown = Object.assign(new Error("Actual's own words"), {
      code: actualCode,
    });
    expect(toOpenError(thrown)).toMatchObject({ code, actualCode });
  });

  it("keeps none of Actual's message", () => {
    const secret = "actual_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const error = toOpenError(
      Object.assign(new Error(`failed with ${secret}`), { code: "x" }),
    );
    expect(error.message).not.toContain(secret);
    expect(error.cause).toBeUndefined();
  });

  it("handles a thrown plain object, as Actual's APIError is", () => {
    expect(
      toOpenError({ type: "APIError", message: "No budget file is open" }),
    ).toMatchObject({
      code: "actual-error",
      actualCode: undefined,
    });
  });

  it("passes an ActualError through", () => {
    const error = new ActualError("closed");
    expect(toOpenError(error)).toBe(error);
  });
});

describe("actualCodeOf", () => {
  it("drops a code that is not a short slug", () => {
    expect(actualCodeOf({ code: "Bearer abc.def" })).toBeUndefined();
    expect(actualCodeOf({ code: "x".repeat(80) })).toBeUndefined();
    expect(actualCodeOf({ code: 42 })).toBeUndefined();
    expect(actualCodeOf("invalid-password")).toBeUndefined();
  });
});
