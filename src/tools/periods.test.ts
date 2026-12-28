import { describe, expect, it } from "vitest";
import {
  daySchema,
  monthlyRange,
  monthRange,
  monthSchema,
  openRange,
} from "./periods.js";

const TODAY = "2026-12-15";
const refusal = { code: "invalid-request" };

describe("days", () => {
  it("are the current month by default, to its last day", () => {
    expect(monthlyRange({}, TODAY)).toEqual({
      start: "2026-12-01",
      end: "2026-12-31",
    });
  });

  it("fill in the end asked for, or the one left out", () => {
    expect(monthlyRange({ end: "2026-09-10" }, TODAY)).toEqual({
      start: "2026-09-01",
      end: "2026-09-10",
    });
    expect(monthlyRange({ start: "2026-09-10" }, TODAY).end).toBe("2026-12-31");
    expect(monthlyRange({ start: "2027-02-10" }, TODAY).end).toBe("2027-02-28");
  });

  it("by month, are a year by default, and sixty months at most", () => {
    expect(monthlyRange({}, TODAY, true)).toEqual({
      start: "2026-01-01",
      end: "2026-12-31",
    });
    const start = "2022-01-31";
    expect(monthlyRange({ start }, TODAY, true).start).toBe(start);
    const longer = { start: "2021-12-31" };
    expect(() => monthlyRange(longer, TODAY, true)).toThrow(
      expect.objectContaining(refusal),
    );
    expect(monthlyRange(longer, TODAY).start).toBe(longer.start);
  });

  it("are refused backwards, and stay open where not asked for", () => {
    const backwards = { start: "2026-02-01", end: "2026-01-01" };
    expect(() => openRange(backwards)).toThrow(
      expect.objectContaining(refusal),
    );
    expect(() => monthlyRange(backwards, TODAY)).toThrow(
      expect.objectContaining(refusal),
    );
    expect(openRange({ start: undefined, end: "2026-01-01" })).toEqual({
      end: "2026-01-01",
    });
  });

  it("must exist", () => {
    expect(daySchema.safeParse("2026-02-30").success).toBe(false);
    expect(monthSchema.safeParse("2026-13").success).toBe(false);
  });
});

describe("months", () => {
  it("are a year up to this one by default", () => {
    const months = monthRange({}, TODAY);
    expect(months).toHaveLength(12);
    expect([months[0], months.at(-1)]).toEqual(["2026-01", "2026-12"]);
  });

  it("are sixty at most, and never backwards", () => {
    expect(monthRange({ start: "2022-01" }, TODAY)).toHaveLength(60);
    expect(() => monthRange({ start: "2021-12" }, TODAY)).toThrow(
      expect.objectContaining(refusal),
    );
    expect(() =>
      monthRange({ start: "2026-03", end: "2026-02" }, TODAY),
    ).toThrow(expect.objectContaining(refusal));
  });
});
