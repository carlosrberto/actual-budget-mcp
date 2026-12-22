import { expect, it } from "vitest";
import { ACCOUNTS, GROUPS, PAYEES, USD } from "../testing/budget.js";
import { row } from "../testing/rows.js";
import { describeSpending } from "./get-spending-summary.js";

const RANGE = { start: "2026-10-01", end: "2026-10-31" };
const BUDGET = {
  accounts: ACCOUNTS,
  groups: GROUPS,
  payees: PAYEES,
  format: USD,
  rows: [
    row({ categoryId: "food", amount: -500, payeeId: "p1" }),
    row({ categoryId: "food", amount: 100, payeeId: "p1" }),
    row({ categoryId: "clubs", amount: -300, payeeId: "p2" }),
    row({ amount: -50 }),
    // A salary nobody has categorized yet.
    row({ amount: 300_000 }),
    row({ categoryId: "salary", amount: 1_000 }),
  ],
};

it("never lets an uncategorized deposit hide spending", () => {
  const answer = describeSpending(BUDGET, RANGE, {
    groupBy: "category",
    limit: 100,
  });
  // -500 + 100 - 300 - 50
  expect(answer.total.cents).toBe(-750);
  expect(
    answer.lines.map((l) => [l.name, l.amount.cents, l.count, l.hidden]),
  ).toEqual([
    ["Food", -400, 2, undefined],
    ["Clubs", -300, 1, true],
    [null, -50, 1, undefined],
  ]);
  expect(answer.leftOut.map((l) => [l.what, l.count, l.amount?.cents])).toEqual(
    [
      ["income", 1, 1_000],
      ["money in with no category", 1, 300_000],
    ],
  );
});

it("keeps in the total what it cuts from the lines", () => {
  const answer = describeSpending(BUDGET, RANGE, {
    groupBy: "payee",
    limit: 1,
  });
  expect(answer.total.cents).toBe(-750);
  expect(answer.lines).toHaveLength(1);
  expect(answer.leftOut[0]).toMatchObject({
    what: "lines past the limit",
    count: 2,
    amount: { cents: -350 },
  });
});
