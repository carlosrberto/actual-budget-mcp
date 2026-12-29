// How a call says an amount, exactly.

import { expect, it } from "vitest";
import { exactAmount, exactCents } from "./money.js";

it.each([
  [0, "0.00"],
  [5, "0.05"],
  [-5, "-0.05"],
  [83333, "833.33"],
  [-123456, "-1234.56"],
])("says %i cents as %s, and back", (cents, amount) => {
  expect(exactAmount(cents)).toBe(amount);
  expect(exactCents(amount)).toBe(cents);
});

it("reads one with fewer decimals, and never as -0", () => {
  expect(["12", "12.5", "-0"].map(exactCents)).toEqual([1200, 1250, 0]);
});
