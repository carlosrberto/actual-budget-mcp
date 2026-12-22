import { expect, it } from "vitest";
import { monthWindow } from "./month-window.js";

const HAS = ["2026-10", "2026-11", "2026-12", "2027-01"];
const TODAY = "2026-12-15";

it("is the default year's months that the budget has, and how many it hasn't", () => {
  expect(monthWindow(HAS, {}, TODAY)).toEqual({
    months: ["2026-10", "2026-11", "2026-12"],
    missing: 9,
  });
});

it("is the months asked for, both ends in", () => {
  expect(monthWindow(HAS, { start: "2026-11", end: "2027-01" }, TODAY)).toEqual(
    { months: ["2026-11", "2026-12", "2027-01"], missing: 0 },
  );
});

it.each([{ start: "2026-09" }, { end: "2027-02" }])(
  "refuses %j, which the budget doesn't have",
  (asked) => {
    expect(() => monthWindow(HAS, asked, TODAY)).toThrow(
      expect.objectContaining({ code: "not-found" }),
    );
  },
);
