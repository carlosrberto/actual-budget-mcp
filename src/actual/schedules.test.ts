// What a schedule is read as over a fake library: what pays it, and the day
// after another. Real schedules are read end to end
// (test/e2e/tools-user-d.test.ts).

import { beforeEach, expect, it, vi } from "vitest";
import { SCHEDULE_ID } from "../testing/schedules.js";
import { laterDayOf, readSchedule } from "./schedules.js";

const { data, getScheduleDates } = vi.hoisted(() => ({
  data: {} as Record<string, unknown[]>,
  getScheduleDates: vi.fn(),
}));
vi.mock("@actual-app/api", () => ({
  q: (table: string) => {
    const query = {
      table,
      serialize: () => ({ filterExpressions: [] }),
      unfilter: () => query,
      filter: () => query,
      select: () => query,
      options: () => query,
    };
    return query;
  },
  aqlQuery: async ({ table }: { table: string }) => ({ data: data[table] }),
  getPreferences: async () => ({}),
  getScheduleDates,
}));

const DUE = "2027-01-05";

beforeEach(() => {
  getScheduleDates.mockReset();
  data.schedules = [{ id: SCHEDULE_ID, next_date: DUE, _date: DUE }];
  data.transactions = [{ id: "paid", schedule: SCHEDULE_ID, date: DUE }];
});

it("leaves a transaction out of what pays it, when asked", async () => {
  const paid = async (without?: string[]) =>
    (await readSchedule(SCHEDULE_ID, "2027-12-31", without))?.schedule
      .occurrences;
  expect(await paid()).toEqual([{ date: DUE, paid: true }]);
  expect(await paid(["paid"])).toEqual([{ date: DUE, paid: false }]);
  expect(await paid(["another"])).toEqual([{ date: DUE, paid: true }]);
});

const WEEKLY = { frequency: "weekly", start: "2026-12-01", interval: "odd" };

it("asks Actual for the day after, with the date as it is stored", async () => {
  getScheduleDates.mockResolvedValueOnce(["2027-01-12"]);
  expect(await laterDayOf(WEEKLY, DUE)).toEqual({
    kind: "on",
    day: "2027-01-12",
  });
  expect(getScheduleDates).toHaveBeenCalledWith(WEEKLY, {
    start: "2027-01-06",
    count: 1,
  });
  getScheduleDates.mockResolvedValueOnce([]);
  expect(await laterDayOf(DUE, DUE)).toEqual({ kind: "none" });
});

it("doesn't take what it can't tell for no day", async () => {
  getScheduleDates.mockRejectedValueOnce(new Error("Invalid date config"));
  expect(await laterDayOf(WEEKLY, DUE)).toEqual({ kind: "unknown" });
  getScheduleDates.mockClear();
  for (const odd of [null, undefined, "2027-01", "2027", { start: DUE }]) {
    expect(await laterDayOf(odd, DUE)).toEqual({ kind: "unknown" });
  }
  expect(getScheduleDates).not.toHaveBeenCalled();
});

it("tells the days of the week before the next, or that it can't", async () => {
  const before = async (_date: unknown) => {
    data.schedules = [{ id: SCHEDULE_ID, next_date: DUE, _date }];
    const read = await readSchedule(SCHEDULE_ID, "2026-12-31");
    return read?.schedule.weekBefore;
  };
  expect(await before(DUE)).toEqual([]);
  expect(getScheduleDates).not.toHaveBeenCalled();
  getScheduleDates.mockResolvedValueOnce(["2026-12-29", DUE]);
  expect(await before(WEEKLY)).toEqual(["2026-12-29"]);
  expect(getScheduleDates).toHaveBeenCalledWith(WEEKLY, {
    start: "2026-12-29",
    end: "2027-01-04",
  });
  getScheduleDates.mockRejectedValueOnce(new Error("Invalid date config"));
  expect(await before(WEEKLY)).toBeNull();
});
