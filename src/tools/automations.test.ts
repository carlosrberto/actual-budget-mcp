// The four tools about budget automations, over a fake budget: what the
// arguments become, and what an answer says. What one must be is the
// adapter's (src/actual/automation-rules.test.ts).

import { describe, expect, it } from "vitest";
import { automationsIn } from "../actual/automation-list.js";
import {
  automationFrom,
  type StoredAutomation,
  storedFrom,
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
  given: Partial<BudgetReader> = {},
) {
  const asked: AutomationsAsked[] = [];
  const steps: string[] = [];
  const reader: Partial<BudgetReader> = {
    format: async () => USD,
    categoryGroups: async () => GROUPS,
    schedules: async () => [schedule()],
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
    ...given,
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
        toApply: {
          category: "food",
          currentAmount: "300.00",
          newAmount: "250.00",
        },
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
      const { list } = listing([having("food", { automations })], {
        schedules: async () => [schedule({ completed })],
      });
      const { categories } = await list();
      return categories.flatMap((it) => it.automations as object[])[0];
    };
    expect(await lineWith(true)).toMatchObject({ scheduleCompleted: true });
    expect(await lineWith(false)).not.toHaveProperty("scheduleCompleted");
  });

  it("says that a tracking budget covers a schedule only when it is due", async () => {
    const cover = { type: "schedule", scheduleId: SCHEDULE_ID, full: false };
    const automations = [automationFrom(cover, 0)];
    for (const type of ["envelope", "tracking"] as const) {
      const { list } = listing([having("food", { automations })], {
        budgetMonth: async () => month({}, { type }),
      });
      expect((await list()).categories).toMatchObject([
        { automations: [{ whenDue: type === "tracking" }] },
      ]);
    }
  });

  it("shows a refill as one, and money it takes out below 0", async () => {
    const lineOf = async (weeksFrom: string | null, keepExcess: boolean) => {
      const terms = { amount: 10000, weeksFrom, keepExcess };
      const automations = automationsIn(
        storedFrom({ kind: "refill-up-to", ...terms }, 1, null),
        { amount: -5000, parts: [0, 0] },
      );
      const { list } = listing([
        having("food", { automations, projected: -5000 }),
      ]);
      const { categories } = await list();
      expect(categories).toMatchObject([{ wouldBudget: { cents: -5000 } }]);
      return categories.flatMap((it) => it.automations as object[]);
    };
    const line = {
      id: expect.stringMatching(/^refill-up-to-/),
      kind: "refill-up-to",
      amount: { cents: 10000, formatted: "$100.00" },
      priority: 1,
      note: null,
      wouldBudget: { cents: -5000, formatted: "-$50.00" },
    };
    expect(await lineOf(null, false)).toEqual([
      { ...line, unit: "month", keepExcess: false },
    ]);
    expect(await lineOf("2027-01-02", true)).toEqual([
      { ...line, unit: "week", starting: "2027-01-02", keepExcess: true },
    ]);
  });

  it("gives amounts below 0 to apply just as they are", async () => {
    const { list } = listing([having("food", { projected: -50 })], {
      rehearseAutomations: async () => ({
        before: month({ food: -30 }),
        categories: [{ categoryId: "food", amount: -50, projected: -50 }],
      }),
    });
    expect((await list({ categories: "Food" })).ifApplied).toMatchObject([
      {
        toApply: { currentAmount: "-0.30", newAmount: "-0.50" },
        short: null,
      },
    ]);
  });

  it("takes as many categories as applying them does", async () => {
    const { list } = listing([]);
    const names = (count: number) =>
      Array.from({ length: count }, (_, index) => `None ${index}`);
    const codeFor = async (count: number) =>
      list({ categories: names(count) }).catch(({ message }) => message);
    expect(await codeFor(101)).toContain("1 to 100");
    expect(await codeFor(100)).not.toContain("1 to 100");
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

  const REFILL = { kind: "refill-up-to", amount: "600" };
  it.each([
    [{}, { weeksFrom: null, keepExcess: true }],
    [
      { unit: "week", starting: "2027-01-02", keepExcess: false },
      { weeksFrom: "2027-01-02", keepExcess: false },
    ],
  ])("asks for a refill: %j", async (more, terms) => {
    const { call, automated } = setup(createBudgetAutomation);
    const { now } = (await call({
      category: "Food",
      automation: { ...REFILL, ...more },
      currentAutomations: [],
    })) as { now: { automations: unknown } };
    expect(automated).toMatchObject([
      { terms: { kind: "refill-up-to", amount: 60000, ...terms } },
    ]);
    expect(now.automations).toMatchObject([{ kind: "refill-up-to" }]);
  });

  it.each([
    ["a day for the month", { starting: "2027-01-02" }, /leave it out/],
    ["weeks from no day", { unit: "week" }, /needs `starting`/],
  ])(
    "refuses a refill with %s, and says what to give",
    async (_, more, why) => {
      const { refused, automated } = setup(createBudgetAutomation);
      const { code, message } = await refused({
        category: "Food",
        automation: { ...REFILL, ...more },
        currentAutomations: [],
      });
      expect(code).toBe("invalid-request");
      expect(message).toMatch(why);
      expect(automated).toEqual([]);
    },
  );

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
      { ...REFILL, unit: "day" },
      { ...REFILL, every: 2 },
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
      { category: "Food", currentAmount: "300", newAmount: "400" },
      { category: "Clubs", currentAmount: "-5.5", newAmount: "400" },
    ],
  };

  it("sets what was worked out in another copy, from what the call says", async () => {
    const { call, rehearsed, budgeted, opened, read } = setup(
      applyBudgetAutomations,
    );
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
    // Tried in one that is only read, which has no way to be sent.
    expect([read(), opened()]).toEqual([1, 1]);
    expect(answer).toMatchObject({
      changed: true,
      categories: [
        { budgeted: { before: { cents: 30000 }, now: { cents: 40000 } } },
        { budgeted: { before: { cents: -550 }, now: { cents: 40000 } } },
      ],
    });
  });

  it("refuses another amount than the person saw, and says which", async () => {
    const { refused, budgeted, opened } = setup(applyBudgetAutomations);
    const [food, clubs] = args.categories;
    const { code, message } = await refused({
      ...args,
      categories: [food, { ...clubs, newAmount: "385" }],
    });
    expect(code).toBe("changed-since");
    expect(message).toContain("categories[1] would have $400.00");
    expect(message).not.toContain("categories[0]");
    expect([budgeted, opened()]).toEqual([[], 0]);
  });

  it("refuses a stale amount before it tries any", async () => {
    const { refused, rehearsed } = setup(applyBudgetAutomations, {
      budgetMonth: async () => month({ food: 1, clubs: -550 }),
    });
    const { code, message } = await refused(args);
    expect(code).toBe("changed-since");
    expect(message).toContain("categories[0] has $0.01");
    expect(rehearsed).toEqual([]);
  });

  it("tries nothing for a repeat, when all have their new amounts", async () => {
    const { call, rehearsed, budgeted } = setup(applyBudgetAutomations, {
      budgetMonth: async () => month({ food: 40000, clubs: 40000 }),
    });
    await call(args);
    expect(rehearsed).toEqual([]);
    // Which finds the same in its own copy, and sends nothing.
    expect(budgeted).toHaveLength(1);
  });

  it("must be told what each has now, and is to have", () => {
    const { accepts } = setup(applyBudgetAutomations);
    expect(accepts(args)).toBe(true);
    for (const given of [
      { category: "Food" },
      { category: "Food", currentAmount: "300" },
      { category: "Food", newAmount: "300" },
    ]) {
      expect(accepts({ ...args, categories: [given] })).toBe(false);
    }
    expect(accepts({ ...args, categories: [] })).toBe(false);
  });
});
