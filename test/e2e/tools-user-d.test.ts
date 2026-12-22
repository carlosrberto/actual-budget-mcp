// A tracking budget's month and every kind of schedule, on user D's
// budget as on 2031-03-10, against the answers in test/seed/user-d.ts.

import { afterAll, beforeAll, expect, it } from "vitest";
import {
  type GetBudgetMonthOutput,
  getBudgetMonth,
} from "../../src/tools/get-budget-month.js";
import {
  type GetSchedulesOutput,
  getSchedules,
} from "../../src/tools/get-schedules.js";
import {
  readStoredBudget,
  type StoredBudget,
} from "../harness/actual-server.js";
import { USER_D_EXPECTED, USER_D_TODAY } from "../seed/user-d.js";
import { context } from "./helpers.js";
import { type ToolRunner, toolRunner } from "./tools.js";

const { userD, containerId } = context();
const stored = () =>
  readStoredBudget(containerId, userD.syncId, userD.cloudFileId);

let tools: ToolRunner;
let before: StoredBudget;

beforeAll(async () => {
  before = await stored();
  tools = await toolRunner(userD, USER_D_TODAY);
});

afterAll(async () => {
  await tools.stop();
  expect(await stored()).toEqual(before);
});

it("get_budget_month gives a tracking budget's own totals, hidden ones not in them", async () => {
  const answer = await tools.run<GetBudgetMonthOutput>(getBudgetMonth, {
    month: "2026-10",
  });
  const { budgetType, ...totals } = answer.totals;
  expect(budgetType).toBe("tracking");
  expect(
    Object.fromEntries(
      Object.entries(totals).map(([name, amount]) => [name, amount.cents]),
    ),
  ).toEqual(USER_D_EXPECTED.october);
  expect(answer.leftOut).toMatchObject([
    { count: 1, amount: { cents: -5000 } },
  ]);
});

it("get_schedules says where each stands, and what is ahead", async () => {
  const answer = await tools.run<GetSchedulesOutput>(getSchedules);
  expect(answer.through).toBe("2031-04-08");
  expect(
    answer.schedules.map((s) => [
      s.name,
      s.status,
      s.nextDate,
      s.amount?.expected.cents,
      s.ahead.dates,
      s.missed.dates,
    ]),
  ).toEqual(USER_D_EXPECTED.schedules);
  expect(answer.totals).toMatchObject({
    toPay: { cents: USER_D_EXPECTED.toPay },
    toReceive: { cents: USER_D_EXPECTED.toReceive },
  });
  expect(answer.leftOut.map((l) => [l.what, l.count, l.amount?.cents])).toEqual(
    [
      ["completed schedules", 1, undefined],
      ["missed payments", 1, -4000],
      ["scheduled transfers", 1, -5000],
    ],
  );
  const byName = new Map(answer.schedules.map((s) => [s.name, s]));
  expect(byName.get("Insurance")?.amount).toMatchObject({
    kind: "range",
    from: { cents: -30000 },
    to: { cents: -20000 },
  });
  expect(byName.get("Cleaner")?.amount?.kind).toBe("approximate");
  expect(byName.get("To savings")?.transferTo?.name).toBe("Savings");
  expect(byName.get("Pay")?.repeats?.on).toEqual([{ day: "FR", nth: -1 }]);
  expect(byName.get("Parking")?.repeats?.weekends).toBe("moved-after");
});

it("get_schedules lists the completed one when asked", async () => {
  const answer = await tools.run<GetSchedulesOutput>(getSchedules, {
    includeCompleted: true,
  });
  expect(answer.schedules.find((s) => s.name === "Old club")).toMatchObject({
    status: "completed",
    ahead: { count: 0 },
  });
});
