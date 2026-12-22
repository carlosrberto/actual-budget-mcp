import { describe, expect, it } from "vitest";
import {
  addDays,
  addMonths,
  countMonths,
  dayOf,
  daysBetween,
  isDay,
  isMonth,
  lastDayOf,
  monthsFrom,
} from "./days.js";

describe("days and months", () => {
  it("knows a real day and a real month", () => {
    expect(["2026-02-28", "2024-02-29"].every(isDay)).toBe(true);
    for (const bad of ["2026-02-29", "2026-2-1", "2026-13-01", "today", ""]) {
      expect(isDay(bad), bad).toBe(false);
    }
    expect(isMonth("2026-12")).toBe(true);
    for (const bad of ["2026-00", "2026-13", "2026-12-01", "2026"]) {
      expect(isMonth(bad), bad).toBe(false);
    }
  });

  it("moves over the ends of months and years", () => {
    expect(addMonths("2026-01", -1)).toBe("2025-12");
    expect(addMonths("2026-11", 14)).toBe("2028-01");
    expect(addDays("2026-02-28", 1)).toBe("2026-03-01");
    expect(addDays("2026-01-01", -1)).toBe("2025-12-31");
    expect(lastDayOf("2026-09")).toBe("2026-09-30");
    expect(lastDayOf("2028-02")).toBe("2028-02-29");
    expect(daysBetween("2026-02-27", "2026-03-02")).toBe(3);
  });

  it("lists the months of a range, both ends in", () => {
    expect(monthsFrom("2026-11", "2027-01")).toEqual([
      "2026-11",
      "2026-12",
      "2027-01",
    ]);
    expect(monthsFrom("2026-02", "2026-01")).toEqual([]);
    expect(countMonths("2025-12", "2026-12")).toBe(13);
  });

  it("writes a moment as the day it is here", () => {
    expect(dayOf(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
  });
});
