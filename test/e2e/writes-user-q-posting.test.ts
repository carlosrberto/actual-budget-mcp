// How paying a schedule keeps Actual from adding its payment again (decision
// 0040): each schedule here is around the day of the run and posts by
// itself. All are paid one way or another through the tools, then Actual's
// own schedule service runs, once, and what is in the account is counted.

import { afterAll, beforeAll, expect, it } from "vitest";
import { addDays } from "../../src/actual/days.js";
import type { ScheduleLine } from "../../src/tools/schedule-line.js";
import { today } from "../seed/apply.js";
import { context } from "./helpers.js";
import { inActual } from "./in-actual.js";
import { type Changed, type Writer, writer } from "./writes.js";

const { userQPosting } = context();
const TODAY = today();
const YESTERDAY = addDays(TODAY, -1);
const LATER = addDays(TODAY, 5);

let q: Writer;
beforeAll(async () => {
  q = await writer(userQPosting);
});
afterAll(async () => {
  await q?.server.close();
});

/** Creates a schedule of `amount`, which tells its payments from others'. */
const planned = (amount: string, start: string, more = {}) =>
  q.call("create_schedule", {
    name: `Bill ${amount}`,
    account: "Checking",
    newPayee: `Payee ${amount}`,
    amount: { kind: "exact", amount: `-${amount}` },
    dates: { repeats: { frequency: "weekly", start } },
    postsAutomatically: true,
    requestKey: `q-plan-${amount}`,
    ...more,
  });

/** A payment that is there before its schedule is, so nothing links it. */
async function paidOn(date: string, amount: string): Promise<string> {
  const { transaction } = await q.call<Changed>("create_transaction", {
    account: "Checking",
    date,
    amount,
    direction: "out",
    requestKey: `q-there-${amount}`,
  });
  return transaction.id;
}

const link = (transactionId: string, amount: string) =>
  q.call<{ paysNextDate: boolean }>("update_transaction_schedule", {
    transactionId,
    schedule: `Bill ${amount}`,
    currentSchedule: null,
  });

const pay = (amount: string, dueDate: string, date: string) =>
  q.call<{ schedule: ScheduleLine }>("create_schedule_payment", {
    schedule: `Bill ${amount}`,
    dueDate,
    date,
    requestKey: `q-pay-${amount}`,
  });

it("has one payment of each, but for an early one that is only linked", async () => {
  const onTheDay = await paidOn(TODAY, "10.01");
  const early = await paidOn(YESTERDAY, "10.02");
  const earlySkipped = await paidOn(YESTERDAY, "10.03");
  for (const amount of ["10.01", "10.02", "10.03", "10.04", "10.05", "10.07"]) {
    await planned(amount, TODAY);
  }
  await planned("10.06", LATER);
  await planned("10.08", LATER, { dates: { once: LATER } });
  await planned("10.09", TODAY, {
    newPayee: undefined,
    transferTo: "Savings",
  });

  expect((await link(onTheDay, "10.01")).paysNextDate).toBe(true);
  expect((await link(early, "10.02")).paysNextDate).toBe(false);
  expect((await link(earlySkipped, "10.03")).paysNextDate).toBe(false);
  await q.call("update_schedule_next_date", {
    schedule: "Bill 10.03",
    skipDate: TODAY,
  });
  const nextWeek = addDays(TODAY, 7);
  const paid = async (amount: string, due: string, date: string) =>
    (await pay(amount, due, date)).schedule;
  // On the day, the link is enough, and Actual moves the date itself.
  expect(await paid("10.04", TODAY, TODAY)).toMatchObject({ status: "paid" });
  // Too early to count, or for a day to come, the date moves with it.
  expect(await paid("10.05", TODAY, YESTERDAY)).toMatchObject({
    nextDate: nextWeek,
  });
  expect(await paid("10.06", LATER, TODAY)).toMatchObject({
    nextDate: addDays(LATER, 7),
  });
  expect(await paid("10.08", LATER, TODAY)).toMatchObject({
    status: "completed",
  });
  expect(await paid("10.09", TODAY, TODAY)).toMatchObject({ status: "paid" });

  await inActual(userQPosting, (library) =>
    library.send("schedule/force-run-service" as never),
  );
  const rows = await q.rows({ start: YESTERDAY, account: "Checking" });
  const times = (cents: number) =>
    rows.filter(({ amount }) => amount.cents === cents).length;
  const counted = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => times(-1000 - n));
  // 10.02 was linked and not skipped; 10.07, which nobody paid, was posted.
  expect(counted).toEqual([1, 2, 1, 1, 1, 1, 1, 1, 1]);
  expect(
    (await q.rows({ start: YESTERDAY, account: "Savings" })).map(
      ({ amount }) => amount.cents,
    ),
  ).toEqual([1009]);
});
