// When a transfer counts; the sums are checked end to end.

import { describe, expect, it } from "vitest";
import { ACCOUNTS, USD } from "../testing/budget.js";
import { row } from "../testing/rows.js";
import { countingDays, describeNetWorth } from "./get-net-worth.js";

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

describe("by account", () => {
  const rows = [
    row({ accountId: "checking", date: "2026-09-10", amount: 900 }),
    row({ accountId: "card", date: "2026-10-10", amount: -200 }),
    { ...out, accountId: "checking" },
    { ...into, accountId: "card" },
  ];
  const months = ["2026-10", "2026-11"];

  it("gives each account's balance, a transfer on its later day", () => {
    const answer = describeNetWorth(ACCOUNTS, rows, months, USD, true);
    expect(
      answer.balances?.map((a) => [a.id, a.months.map((m) => m.balance.cents)]),
    ).toEqual([
      ["checking", [900, 400]],
      ["card", [-200, 300]],
    ]);
    expect(answer.months.map((m) => m.netWorth.cents)).toEqual([700, 700]);
    expect(answer.leftOut).toMatchObject([{ count: 2 }]);
  });

  it("is absent unless asked", () => {
    const answer = describeNetWorth(ACCOUNTS, rows, months, USD);
    expect(answer).not.toHaveProperty("balances");
    expect(answer).not.toHaveProperty("leftOut");
  });

  it("is refused when the answer would be too long", () => {
    const accounts = Array.from({ length: 400 }, (_, n) => ({
      ...(ACCOUNTS[0] as (typeof ACCOUNTS)[number]),
      id: `a${n}`,
    }));
    const some = accounts.map(({ id }) => row({ accountId: id }));
    expect(() => describeNetWorth(accounts, some, months, USD, true)).toThrow(
      expect.objectContaining({ code: "invalid-request" }),
    );
  });
});
