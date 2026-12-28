import { expect, it } from "vitest";
import { checkFits, fitting, MAX_CHARS } from "./answer-size.js";

it("keeps the first items that fit next to the rest", () => {
  // Two characters are the quotes; each item is two, and a comma.
  const restOf = (left: number) => "x".repeat(MAX_CHARS - 2 - left);
  expect(fitting([10, 20, 30], restOf(8))).toEqual([10, 20]);
  expect(fitting([10, 20, 30], restOf(9))).toEqual([10, 20, 30]);
  expect(fitting([10, 20, 30], restOf(0))).toEqual([]);
});

it("refuses an answer that doesn't fit, and says what to ask instead", () => {
  const fits = "x".repeat(MAX_CHARS - 2);
  expect(checkFits(fits, "Ask for less.")).toBe(fits);
  expect(() => checkFits(`${fits}x`, "Ask for less.")).toThrow(
    expect.objectContaining({
      code: "invalid-request",
      message: "That is too much for one answer. Ask for less.",
    }),
  );
});
