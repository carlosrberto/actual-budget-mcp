// Budget automations of a tracking budget, in a currency without decimals,
// through MCP against the real Actual: there income has them too. User R's
// tracking budget is this file's alone.

import * as api from "@actual-app/api";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type BudgetedAnswer, from, monthOf } from "./budgeted.js";
import { context } from "./helpers.js";
import { inActual } from "./in-actual.js";
import { type Writer, writer } from "./writes.js";

const MONTH = "2026-11";
const { userRTracking } = context();

let r: Writer;
beforeAll(async () => {
  r = await writer(userRTracking);
});
afterAll(async () => {
  await r?.server.close();
});

it("creates them for income, and a hidden category, in whole yen", async () => {
  for (const [category, amount] of [
    ["Salary", "200000"],
    ["Food", "30000"],
    ["Gifts", "500"],
  ]) {
    expect(
      await r.call("create_budget_automation", {
        category,
        automation: { kind: "fixed-amount", amount, starting: "2026-11-01" },
        currentAutomations: [],
      }),
    ).toMatchObject({
      created: true,
      now: { wouldBudget: { cents: Number(amount) * 100 }, problem: null },
    });
  }
  expect(
    await r.refused("create_budget_automation", {
      category: "Fun",
      automation: {
        kind: "fixed-amount",
        amount: "5.50",
        starting: "2026-11-01",
      },
      currentAutomations: [],
    }),
  ).toContain("no decimals");
});

const LIST = "list_budget_automations";
const APPLY = "apply_budget_automations";
const SET = "update_budget_month_amounts";
const apply = (...categories: [string, string, string][]) => ({
  month: MONTH,
  categories: categories.map(([category, currentAmount, newAmount]) => ({
    category,
    currentAmount,
    newAmount,
  })),
});
const previewed = async (...categories: string[]) => {
  const { ifApplied } = await r.call<{ ifApplied: { toApply: object }[] }>(
    LIST,
    { month: MONTH, categories },
  );
  return { month: MONTH, categories: ifApplied.map((it) => it.toApply) };
};

it("saves nothing once the income planned has changed what they give", async () => {
  // Food asks for 30,000, and there are 25,000: what it has counts as there.
  await r.call(SET, {
    month: MONTH,
    categories: [{ category: "Salary", currentAmount: "0", amount: "25000" }],
  });
  const seen = await previewed("Food");
  expect(seen.categories).toMatchObject([
    { currentAmount: "10000.00", newAmount: "25000.00" },
  ]);
  await r.call(SET, {
    month: MONTH,
    categories: [
      { category: "Salary", currentAmount: "25000", amount: "28000" },
    ],
  });
  const before = await monthOf(r, MONTH);
  const sent = await r.messages();
  expect(await r.refused(APPLY, seen)).toMatch(
    /changed-since.*categories\[0\] would have ¥28,000 \(2800000 cents\)/,
  );
  expect(await r.messages()).toBe(sent);
  expect(await monthOf(r, MONTH)).toEqual(before);
  await r.call(SET, {
    month: MONTH,
    categories: [{ category: "Salary", currentAmount: "28000", amount: "0" }],
  });
});

it("applies them together as Actual does, and a repeat never again", async () => {
  const before = await monthOf(r, MONTH);
  // Actual comes to Gifts first, when nothing is planned to come in yet.
  const args = apply(["Salary", "0", "200000"], ["Gifts", "0", "0"]);
  const answer = await r.call<BudgetedAnswer>(APPLY, args);
  expect(answer).not.toHaveProperty("toBudget");
  expect(answer).toMatchObject({
    changed: true,
    categories: [
      { budgeted: from(0, 20000000) },
      { budgeted: from(0, 0), hidden: true },
    ],
  });
  const after = await monthOf(r, MONTH);
  expect(after.budgeted).toEqual({
    ...before.budgeted,
    Salary: 20000000,
  });
  // Applied again now, Actual would find the income there, and budget for
  // Gifts as well: the same call is found done instead.
  expect((await previewed("Gifts")).categories).toMatchObject([
    { newAmount: "500.00" },
  ]);
  const sent = await r.messages();
  expect(await r.call<BudgetedAnswer>(APPLY, args)).toMatchObject({
    changed: false,
  });
  expect(await r.messages()).toBe(sent);
  expect(await monthOf(r, MONTH)).toEqual(after);
});

it("has the income there for what is applied after it", async () => {
  const args = await previewed("Food", "Gifts");
  expect(await r.call<BudgetedAnswer>(APPLY, args)).toMatchObject({
    changed: true,
    categories: [
      { budgeted: from(1000000, 3000000) },
      { budgeted: from(0, 50000), hidden: true },
    ],
  });
  expect(await r.call<BudgetedAnswer>(APPLY, args)).toMatchObject({
    changed: false,
  });
});

it("applies a part of a yen, which its own form rounds", async () => {
  await r.call("create_budget_automation", {
    category: "Fun",
    // Twelve months, November to October: 833.33.
    automation: { kind: "save-by-date", amount: "10000", month: "2027-10" },
    currentAutomations: [],
  });
  const args = await previewed("Fun");
  expect(args.categories).toMatchObject([{ newAmount: "833.33" }]);
  expect(await r.call<BudgetedAnswer>(APPLY, args)).toMatchObject({
    categories: [{ budgeted: from(0, 83333) }],
  });
});

describe("covering a schedule", () => {
  const COVER = { kind: "cover-schedule", schedule: "Boiler" };
  const tryNew = (automation: object) => ({
    month: MONTH,
    tryNew: { category: "Bills", automation },
  });

  it("is done by Actual all in the month it is due, whatever is stored", async () => {
    const ran = await inActual(userRTracking, async (library) => {
      const schedules = await api.getSchedules();
      const { id } = schedules.find(({ name }) => name === "Boiler") ?? {};
      const asks = async (month: string, full: boolean) => {
        const { budgeted } = await library.send(
          "budget/dry-run-category-template",
          {
            month,
            categoryId: userRTracking.categoryIds.bills as string,
            templates: [
              {
                directive: "template",
                type: "schedule",
                scheduleId: id,
                name: "Boiler",
                full,
                priority: 1,
              },
            ] as never,
          },
        );
        return budgeted;
      };
      return [
        [await asks("2026-10", false), await asks(MONTH, false)],
        [await asks("2026-10", true), await asks(MONTH, true)],
      ];
    });
    expect(
      ran,
      "Actual saves up for a schedule in a tracking budget now: newStored in src/actual/automation-rules.ts refuses it, and decision 0046 says why",
    ).toEqual([
      [0, 6000000],
      [0, 6000000],
    ]);
  });

  it("is refused month by month, and taken when due", async () => {
    for (const args of [COVER, { ...COVER, whenDue: false }]) {
      expect(await r.refused(LIST, tryNew(args))).toMatch(
        /all in the month it is due/,
      );
      expect(
        await r.refused("create_budget_automation", {
          category: "Bills",
          automation: args,
          currentAutomations: [],
        }),
      ).toMatch(/all in the month it is due/);
    }
    const { categories } = await r.call<{ categories: unknown }>(
      LIST,
      tryNew({ ...COVER, whenDue: true }),
    );
    expect(categories).toMatchObject([
      {
        problem: null,
        wouldBudget: { cents: 6000000 },
        automations: [{ whenDue: true }],
      },
    ]);
  });
});

it("fills up from what was left over only where the category rolls over", async () => {
  // Both had 15,000 budgeted in October, and spent none of it.
  await inActual(userRTracking, async () => {
    for (const key of ["pets", "clothes"]) {
      const id = userRTracking.categoryIds[key] as string;
      await api.setBudgetAmount("2026-10", id, 1500000);
    }
    const pets = userRTracking.categoryIds.pets as string;
    await api.setBudgetCarryover("2026-10", pets, true);
  });
  const asks = async (category: string, amount: string) => {
    const automation = { kind: "refill-up-to", amount, keepExcess: false };
    const { categories } = await r.call<{
      categories: { wouldBudget: { cents: number } }[];
    }>(LIST, { month: MONTH, tryNew: { category, automation } });
    return categories.map((it) => it.wouldBudget.cents);
  };
  expect(await asks("Pets", "20000")).toEqual([500000]);
  expect(await asks("Pets", "10000")).toEqual([-500000]);
  expect(await asks("Clothes", "20000")).toEqual([2000000]);
  expect(await asks("Clothes", "10000")).toEqual([1000000]);
});

it("refuses to fill up income, which has nothing left over", async () => {
  expect(
    await r.refused("create_budget_automation", {
      category: "Side job",
      automation: { kind: "refill-up-to", amount: "100" },
      currentAutomations: [],
    }),
  ).toMatch(/nothing left over/);
});

it("says that income's automations in its notes can't be applied here", async () => {
  await inActual(userRTracking, async (library) => {
    await library.send("notes-save", {
      id: userRTracking.categoryIds.side as string,
      note: "#template 100",
    });
  });
  const { categories, ifApplied } = await r.call<{
    categories: unknown;
    ifApplied: unknown;
  }>(LIST, { month: MONTH, categories: "Side job" });
  expect(ifApplied).toBeNull();
  expect(categories).toMatchObject([
    { keptIn: "notes", problem: expect.stringMatching(/income category/) },
  ]);
  expect(await r.refused(APPLY, apply(["Side job", "0", "100"]))).toMatch(
    /categories\[0\] is income with automations in its notes/,
  );
});
