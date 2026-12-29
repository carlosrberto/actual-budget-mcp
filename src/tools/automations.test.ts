// The four tools about budget automations, over a fake budget: what the
// arguments become, and what an answer says. What one must be is the
// adapter's (src/actual/automation-rules.test.ts).

import { describe, expect, it } from "vitest";
import {
  automationFrom,
  type StoredAutomation,
} from "../actual/automation-terms.js";
import type {
  AutomationsAsked,
  BudgetReader,
  CategoryAutomations,
} from "../actual/index.js";
import { GROUPS, USD } from "../testing/budget.js";
import { AUTOMATION, setup, TODAY } from "../testing/change-tool.js";
import { fakeReader } from "../testing/fake-reader.js";
import { month } from "../testing/months.js";
import { SCHEDULE_ID, schedule } from "../testing/schedules.js";
import { applyBudgetAutomations } from "./apply-budget-automations.js";
import { budgetAccess } from "./budget-access.js";
import { createBudgetAutomation } from "./create-budget-automation.js";
import { deleteBudgetAutomation } from "./delete-budget-automation.js";
import { listBudgetAutomations } from "./list-budget-automations.js";

const FIXED = {
  kind: "fixed-amount",
  amount: "400",
  starting: "2026-12-01",
} as const;

const having = (
  categoryId: string,
  more: Partial<CategoryAutomations> = {},
): CategoryAutomations => ({
  categoryId,
  source: "automations",
  automations: [AUTOMATION],
  noteLines: [],
  projected: 40000,
  problem: null,
  ...more,
});

/** list_budget_automations over these, and what it asked for. */
function listing(
  categories: readonly CategoryAutomations[],
  completed = false,
) {
  const asked: AutomationsAsked[] = [];
  const steps: string[] = [];
  const reader: Partial<BudgetReader> = {
    format: async () => USD,
    categoryGroups: async () => GROUPS,
    schedules: async () => [schedule({ completed })],
    budgetMonth: async () => month({ food: 30000 }),
    automations: async (what) => {
      steps.push("read");
      asked.push(what);
      return { shownInActual: true, categories };
    },
    rehearseAutomations: async ({ categoryIds }) => {
      steps.push("rehearsed");
      return {
        before: month({ food: 30000 }),
        categories: categoryIds.map((categoryId) => ({
          categoryId,
          amount: 25000,
          projected: 40000,
        })),
      };
    },
  };
  const { input, output, run } = listBudgetAutomations;
  const list = async (args: object = {}) =>
    output.parse(
      await run(input.parse(args), {
        budget: budgetAccess({
          open: async () => fakeReader(reader),
          dispose: () => undefined,
        }),
        today: () => TODAY,
      }),
    ) as {
      month: string;
      categories: Record<string, unknown>[];
      ifApplied: unknown;
    };
  return { list, asked, steps };
}

describe("list_budget_automations", () => {
  it("lists every category's for this month, and tries nothing", async () => {
    const { list, asked, steps } = listing([having("food"), having("clubs")]);
    const answer = await list();
    expect(asked).toEqual([{ month: "2026-12" }]);
    expect(steps).toEqual(["read"]);
    expect(answer).toMatchObject({
      month: "2026-12",
      shownInActual: true,
      ifApplied: null,
      categories: [
        {
          category: { id: "food", name: "Food" },
          hidden: false,
          automations: [
            {
              id: AUTOMATION.id,
              kind: "fixed-amount",
              amount: { cents: 40000, formatted: "$400.00" },
              every: 1,
              unit: "month",
              wouldBudget: { cents: 40000 },
            },
          ],
        },
        // Its group is hidden.
        { category: { name: "Clubs" }, hidden: true },
      ],
    });
  });

  it("says what applying some together leaves, and what falls short", async () => {
    const { list, steps } = listing([having("food"), having("pets")]);
    const answer = await list({ categories: ["Food"] });
    expect(steps).toEqual(["read", "rehearsed"]);
    expect(answer.categories).toHaveLength(1);
    expect(answer.ifApplied).toMatchObject([
      {
        category: { name: "Food" },
        budgeted: { now: { cents: 30000 }, after: { cents: 25000 } },
        short: { cents: 15000 },
      },
    ]);
  });

  it.each([
    ["one has a problem", [having("food", { problem: "schedule-missing" })]],
    ["one has none", []],
  ])("tries none together when %s", async (_, categories) => {
    const { list, steps } = listing(categories);
    expect(await list({ categories: "Food" })).toMatchObject({
      ifApplied: null,
    });
    expect(steps).toEqual(["read"]);
  });

  it("asks for one that isn't there as creating it would", async () => {
    const { list, asked } = listing([having("food"), having("pets")]);
    const answer = await list({
      month: "2027-01",
      tryNew: {
        category: "food",
        automation: { kind: "cover-schedule", schedule: "rent" },
      },
    });
    expect(asked).toEqual([
      {
        month: "2027-01",
        proposed: {
          categoryId: "food",
          terms: {
            kind: "cover-schedule",
            scheduleId: SCHEDULE_ID,
            whenDue: false,
          },
        },
      },
    ]);
    expect(answer.categories).toHaveLength(1);
  });

  it("says that the schedule of one is completed", async () => {
    const cover = {
      type: "schedule",
      scheduleId: SCHEDULE_ID,
      name: "Rent",
      priority: 1,
    };
    const lineWith = async (completed: boolean) => {
      const automations = [automationFrom(cover, 9000)];
      const { list } = listing([having("food", { automations })], completed);
      const { categories } = await list();
      return categories.flatMap((it) => it.automations as object[])[0];
    };
    expect(await lineWith(true)).toMatchObject({ scheduleCompleted: true });
    expect(await lineWith(false)).not.toHaveProperty("scheduleCompleted");
  });

  it("refuses both at once", async () => {
    const { list } = listing([]);
    await expect(async () =>
      list({
        categories: "Food",
        tryNew: { category: "Food", automation: FIXED },
      }),
    ).rejects.toMatchObject({ code: "invalid-request" });
  });

  it("shows a kind it doesn't know, notes, a schedule gone, and one over", async () => {
    const odd: StoredAutomation = { type: "future", amount: 5 };
    const cover = { type: "schedule", scheduleId: "gone", name: "Gym" };
    const by = { type: "by", amount: 5, month: "2026-01", priority: 1 };
    const { list } = listing([
      having("food", {
        automations: [odd, cover, by].map((it) => automationFrom(it, null)),
        projected: null,
        problem: "schedule-missing",
      }),
      having("pets", {
        source: "notes",
        automations: [],
        noteLines: ["#template 5"],
      }),
    ]);
    const { categories } = await list();
    expect(categories).toMatchObject([
      {
        problem: expect.stringMatching(/schedule that was deleted/),
        wouldBudget: null,
        automations: [
          { kind: "unknown", stored: odd, wouldBudget: null },
          { kind: "cover-schedule", schedule: null },
          { kind: "save-by-date", month: "2026-01", over: true },
        ],
      },
      { keptIn: "notes", noteLines: ["#template 5"] },
    ]);
  });
});

describe("create_budget_automation", () => {
  it("asks for it after those there are, and answers the category", async () => {
    const { call, automated, logged } = setup(createBudgetAutomation);
    const answer = await call({
      category: "Food",
      automation: {
        kind: "save-by-date",
        amount: "1200",
        month: "2027-12",
        repeatsEveryMonths: 12,
      },
      currentAutomations: ["a", "b"],
    });
    expect(automated).toEqual([
      {
        categoryId: "food",
        terms: {
          kind: "save-by-date",
          amount: 120000,
          month: "2027-12",
          everyMonths: 12,
        },
        current: ["a", "b"],
        month: "2026-12",
      },
    ]);
    expect(answer).toMatchObject({
      created: true,
      month: "2026-12",
      shownInActual: false,
      now: { automations: [{ repeatsEveryMonths: 12 }] },
    });
    expect(logged).toHaveLength(1);
  });

  it("takes only the kinds it makes, and must be told what there is", () => {
    const { accepts } = setup(createBudgetAutomation);
    const args = {
      category: "Food",
      automation: FIXED,
      currentAutomations: [],
    };
    expect(accepts(args)).toBe(true);
    expect(accepts({ category: "Food", automation: FIXED })).toBe(false);
    for (const automation of [
      { kind: "whatever-is-left" },
      { ...FIXED, limit: 5 },
      { ...FIXED, amount: "1,000" },
      { ...FIXED, starting: "2026-02-31" },
    ]) {
      expect(accepts({ ...args, automation })).toBe(false);
    }
  });
});

describe("delete_budget_automation", () => {
  const args = {
    category: "Food",
    automation: AUTOMATION.id,
    currentAutomations: [AUTOMATION.id],
  };

  it("answers with the one deleted, and what is left", async () => {
    const { call, unautomated } = setup(deleteBudgetAutomation);
    const answer = await call(args);
    expect(unautomated).toEqual([
      {
        categoryId: "food",
        automationId: AUTOMATION.id,
        current: [AUTOMATION.id],
        month: "2026-12",
      },
    ]);
    expect(answer).toMatchObject({
      deleted: { id: AUTOMATION.id, amount: { cents: 40000 } },
      now: { automations: [] },
    });
    expect(answer.deleted).not.toHaveProperty("wouldBudget");
  });

  it("says that it was gone already", async () => {
    const { call, logged } = setup(deleteBudgetAutomation, {
      deleteAutomation: async () => ({
        changed: false,
        shownInActual: true,
        removed: null,
        now: having("food", { automations: [] }),
      }),
    });
    expect(await call(args)).toMatchObject({ deleted: null });
    expect(logged).toEqual([]);
  });
});

describe("apply_budget_automations", () => {
  const args = {
    month: "2026-12",
    categories: [
      { category: "Food", currentAmount: "300" },
      { category: "Clubs", currentAmount: "-5.5" },
    ],
  };

  it("sets what was worked out in another copy, from what the call says", async () => {
    const { call, rehearsed, budgeted, opened } = setup(applyBudgetAutomations);
    const answer = await call(args);
    expect(rehearsed).toEqual([
      { month: "2026-12", categoryIds: ["food", "clubs"] },
    ]);
    expect(budgeted).toEqual([
      {
        month: "2026-12",
        categories: [
          { categoryId: "food", current: 30000, amount: 40000 },
          { categoryId: "clubs", current: -550, amount: 40000 },
        ],
      },
    ]);
    // What was tried in the first is never sent.
    expect(opened()).toBe(2);
    expect(answer).toMatchObject({
      changed: true,
      categories: [
        { budgeted: { before: { cents: 30000 }, now: { cents: 40000 } } },
        { budgeted: { before: { cents: -550 }, now: { cents: 40000 } } },
      ],
    });
  });

  it("refuses amounts that aren't the call's, before it changes any", async () => {
    // As after a first call that was saved, when applying again gives more.
    const { refused, budgeted } = setup(applyBudgetAutomations, {
      rehearseAutomations: async () => ({
        before: month({ food: 40000, clubs: -550 }),
        categories: [
          { categoryId: "food", amount: 40000, projected: 40000 },
          { categoryId: "clubs", amount: 500, projected: 500 },
        ],
      }),
    });
    const { code, message } = await refused(args);
    expect(code).toBe("changed-since");
    expect(message).toContain("categories[0] has $400.00");
    expect(message).not.toContain("categories[1]");
    expect(budgeted).toEqual([]);
  });

  it("must be told what each has now", () => {
    const { accepts } = setup(applyBudgetAutomations);
    expect(accepts(args)).toBe(true);
    expect(accepts({ ...args, categories: [{ category: "Food" }] })).toBe(
      false,
    );
    expect(accepts({ ...args, categories: [] })).toBe(false);
  });
});
