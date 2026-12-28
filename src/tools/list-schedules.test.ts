// What list_schedules totals, and what it says it left out.

import { expect, it } from "vitest";
import type { Schedule } from "../actual/index.js";
import { ACCOUNTS, PAYEES, USD } from "../testing/budget.js";
import { describeSchedules } from "./list-schedules.js";

const TODAY = "2026-12-15";

function schedule(name: string, fields: Partial<Schedule>): Schedule {
  const date = fields.nextDate ?? "2026-12-20";
  return {
    id: name,
    name,
    payeeId: "p1",
    accountId: "checking",
    amount: { kind: "exact", from: -100, to: -100 },
    nextDate: date,
    completed: false,
    postsAutomatically: false,
    upcomingLength: "7",
    recurrence: null,
    occurrences: [{ date, paid: false }],
    weekBefore: [],
    expanded: true,
    ...fields,
  };
}

const describeAll = (schedules: Schedule[], days = 30) =>
  describeSchedules(
    { schedules, accounts: ACCOUNTS, payees: PAYEES, format: USD },
    { today: TODAY, days },
    false,
  );

it("totals what is ahead, and says apart each kind it doesn't", () => {
  const answer = describeAll([
    schedule("bill", {}),
    schedule("range", { amount: { kind: "range", from: -300, to: -101 } }),
    schedule("pay", { amount: { kind: "exact", from: 5_000, to: 5_000 } }),
    schedule("missed", { nextDate: "2026-12-10" }),
    schedule("missed, posts", {
      nextDate: "2026-12-11",
      postsAutomatically: true,
    }),
    schedule("transfer", { payeeId: "p3" }),
    schedule("no amount", { amount: null }),
    schedule("closed", { accountId: "old" }),
    schedule("unreadable", { expanded: false }),
    schedule("over", { completed: true }),
  ]);
  expect(answer.totals).toMatchObject({
    // -100, -200.5 rounded as Actual does, and -100
    toPay: { cents: -400 },
    toReceive: { cents: 5_000 },
  });
  expect(answer.leftOut.map((l) => [l.what, l.count, l.amount?.cents])).toEqual(
    [
      ["completed schedules", 1, undefined],
      ["missed payments", 1, -100],
      ["missed payments that post by themselves", 1, -100],
      ["scheduled transfers", 1, -100],
      ["payments with no amount", 1, undefined],
      ["schedules of closed accounts", 1, undefined],
      ["schedules whose repetition can't be read", 1, undefined],
    ],
  );
  expect(
    answer.schedules.find((s) => s.name === "transfer")?.transferTo?.name,
  ).toBe("Account card");
});

it("looks as many days ahead as asked, today the first", () => {
  const soon = [
    schedule("today", { nextDate: TODAY }),
    schedule("tomorrow", { nextDate: "2026-12-16" }),
  ];
  expect(describeAll(soon, 1)).toMatchObject({
    through: TODAY,
    totals: { toPay: { cents: -100 } },
  });
  expect(describeAll(soon, 2).totals.toPay.cents).toBe(-200);
});
