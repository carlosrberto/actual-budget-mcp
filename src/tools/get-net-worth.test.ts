// When a transfer counts; the sums are checked end to end.

import { expect, it } from "vitest";
import { row } from "../testing/rows.js";
import { countingDays } from "./get-net-worth.js";

const out = row({
  id: "out",
  accountId: "a",
  date: "2026-10-31",
  amount: -500,
  transferId: "in",
});
const into = row({
  id: "in",
  accountId: "b",
  date: "2026-11-02",
  amount: 500,
  transferId: "out",
});

it("counts both sides of a transfer on the later day, whichever is first", () => {
  const dayOf = countingDays([out, into]);
  expect([dayOf(out), dayOf(into)]).toEqual(["2026-11-02", "2026-11-02"]);
});

it.each([
  ["is missing", []],
  ["doesn't point back", [{ ...into, transferId: "another" }]],
  ["has another amount", [{ ...into, amount: 400 }]],
  ["is in the same account", [{ ...into, accountId: "a" }]],
])("keeps a side's own day when the other %s", (_, others) => {
  expect(countingDays([out, ...others])(out)).toBe("2026-10-31");
});
