import { expect, it } from "vitest";
import { checkFits, fitting, MAX_CHARS } from "./answer-size.js";

it("keeps the first items that fit", () => {
  // Three characters each, with the comma or bracket.
  expect(fitting([10, 20, 30], 6)).toEqual([10, 20]);
  expect(fitting([10, 20, 30], 9)).toEqual([10, 20, 30]);
});

it("refuses what doesn't fit, and says what to ask instead", () => {
  const half = "x".repeat(MAX_CHARS / 2);
  expect(() => checkFits([half], "Ask for less.")).not.toThrow();
  expect(() => checkFits([half, half], "Ask for less.")).toThrow(
    expect.objectContaining({
      code: "invalid-request",
      message: "That is too much for one answer. Ask for less.",
    }),
  );
});
