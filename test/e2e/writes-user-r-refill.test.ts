// Budget automations that fill a category up to an amount, through MCP
// against the real Actual (decision 0050): Actual stores each in two parts,
// which are one to whoever calls, and never there one without the other.
// User R's budget to refill is this file's alone.

import * as api from "@actual-app/api";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { StoredAutomation } from "../../src/actual/automation-terms.js";
import { ENV } from "../../src/config.js";
import { type HoldProxy, startHoldProxy } from "../harness/hold-proxy.js";
import { type BudgetedAnswer, from, monthOf } from "./budgeted.js";
import { context } from "./helpers.js";
import { inActual } from "./in-actual.js";
import { cutShort, type Writer, writer } from "./writes.js";

type Args = Record<string, unknown>;

const JANUARY = "2027-01";
const LIST = "list_budget_automations";
const CREATE = "create_budget_automation";
const DELETE = "delete_budget_automation";
const APPLY = "apply_budget_automations";
const SET = "update_budget_month_amounts";

const { userRRefill: person, serverUrl } = context();
const idOf = (key: string) => person.categoryIds[key] as string;

interface Line {
  readonly id: string;
  readonly kind: string;
  readonly wouldBudget: { readonly cents: number } | null;
}
interface Category {
  readonly automations: readonly Line[];
  readonly wouldBudget: { readonly cents: number } | null;
}
interface Listed {
  readonly categories: readonly Category[];
  readonly ifApplied: readonly { readonly toApply: object }[] | null;
}
interface Made {
  readonly created?: boolean;
  readonly deleted?: Line | null;
  readonly now: Category;
}

let proxy: HoldProxy;
let r: Writer;
beforeAll(async () => {
  proxy = await startHoldProxy(serverUrl);
  r = await writer(person, { [ENV.serverUrl]: proxy.url });
});
afterAll(async () => {
  await r?.server.close();
  await proxy?.close();
});

const refill = (amount: string, more: object = {}) => ({
  kind: "refill-up-to",
  amount,
  ...more,
});
const list = (args: Args) => r.call<Listed>(LIST, { month: JANUARY, ...args });
const linesOf = async (category: string) => {
  const { categories } = await list({ categories: category });
  return categories.flatMap((it) => it.automations);
};
const idsIn = async (category: string) =>
  (await linesOf(category)).map(({ id }) => id);
const create = async (category: string, automation: object) =>
  r.call<Made>(CREATE, {
    category,
    automation,
    currentAutomations: await idsIn(category),
  });
/** What the list gives to apply it with. */
const previewed = async (category: string) => {
  const { ifApplied } = await list({ categories: category });
  return {
    month: JANUARY,
    categories: (ifApplied ?? []).map(({ toApply }) => toApply),
  };
};
const asks = async (category: string, automation: object) => {
  const { categories } = await list({ tryNew: { category, automation } });
  return categories[0]?.wouldBudget?.cents;
};

/** Refused, with Actual's server as it was. */
async function refused(tool: string, args: Args): Promise<string> {
  const before = await r.messages();
  const said = await r.refused(tool, args);
  expect(await r.messages()).toBe(before);
  return said;
}

/** A category's list, as the text that Actual stores. */
const storedOf = (key: string) =>
  inActual(person, async () => {
    const { data } = (await api.aqlQuery(
      api
        .q("categories")
        .filter({ id: idOf(key) })
        .select(["goal_def"]),
    )) as { data: { goal_def: string | null }[] };
    return data[0]?.goal_def ?? null;
  });

const storeInActual = (key: string, templates: readonly StoredAutomation[]) =>
  inActual(person, (library) =>
    library.send("budget/set-category-automations", {
      categoriesWithTemplates: [
        { id: idOf(key), templates: templates as never },
      ],
      source: "ui",
    }),
  );

const LIMIT = {
  directive: "template",
  type: "limit",
  amount: 100,
  period: "monthly",
  hold: false,
  priority: null,
};
const REFILL = { directive: "template", type: "refill", priority: 1 };
const MINE = {
  directive: "template",
  type: "from-the-future",
  priority: 2,
  deep: { kept: [1, null] },
};

it.each<[string, string, object, number]>([
  ["what is missing", "Food", refill("600"), 22055],
  ["all of it with nothing left over", "Clothes", refill("600"), 60000],
  ["nothing above it", "Fun", refill("100"), 0],
  ["nothing at it", "Pets", refill("100", { keepExcess: false }), 0],
  [
    "less than nothing above it, if asked",
    "Fun",
    refill("100", { keepExcess: false }),
    -5000,
  ],
  // The 2nd, 9th, 16th, 23rd and 30th.
  [
    "an amount for each week",
    "Fuel",
    refill("400", { unit: "week", starting: "2027-01-02" }),
    200000,
  ],
  [
    "each week from a day long past",
    "Fuel",
    refill("400", { unit: "week", starting: "2020-01-04" }),
    200000,
  ],
  [
    "only the weeks since a day in the month",
    "Fuel",
    refill("400", { unit: "week", starting: "2027-01-16" }),
    120000,
  ],
  [
    "nothing before the weeks begin",
    "Fun",
    refill("400", { unit: "week", starting: "2027-02-06" }),
    0,
  ],
])("tries one, saving nothing: %s", async (_, category, automation, cents) => {
  const before = await r.messages();
  expect(await asks(category, automation)).toBe(cents);
  expect(await r.messages()).toBe(before);
});

it("creates both in one, once, budgets nothing, and applies what was tried", async () => {
  const before = await monthOf(r, JANUARY);
  const args = {
    category: "Food",
    automation: refill("600"),
    currentAutomations: [],
  };
  const { created, now } = await r.call<Made>(CREATE, args);
  expect(created).toBe(true);
  expect(now.automations).toMatchObject([
    {
      id: expect.stringMatching(/^refill-up-to-/),
      kind: "refill-up-to",
      amount: { cents: 60000 },
      unit: "month",
      keepExcess: true,
      priority: 1,
    },
  ]);
  expect(JSON.parse((await storedOf("food")) ?? "")).toEqual([
    { ...LIMIT, amount: 600, hold: true },
    REFILL,
  ]);
  expect(await monthOf(r, JANUARY)).toEqual(before);

  const sent = await r.messages();
  expect(await r.call<Made>(CREATE, args)).toMatchObject({
    created: false,
    now: { automations: [{ id: now.automations[0]?.id }] },
  });
  expect(await r.messages()).toBe(sent);

  expect(await linesOf("Food")).toMatchObject([
    { wouldBudget: { cents: 22055 } },
  ]);
  expect(
    await r.call<BudgetedAnswer>(APPLY, await previewed("Food")),
  ).toMatchObject({
    changed: true,
    categories: [{ budgeted: from(0, 22055), balance: from(37945, 60000) }],
  });
});

it("deletes both, once", async () => {
  const currentAutomations = await idsIn("Food");
  expect(currentAutomations).toHaveLength(1);
  const args = {
    category: "Food",
    automation: currentAutomations[0],
    currentAutomations,
  };
  expect(await r.call<Made>(DELETE, args)).toMatchObject({
    deleted: { kind: "refill-up-to", amount: { cents: 60000 } },
    now: { automations: [] },
  });
  expect(await storedOf("food")).toBeNull();
  const sent = await r.messages();
  expect(await r.call<Made>(DELETE, args)).toMatchObject({ deleted: null });
  expect(await r.messages()).toBe(sent);
});

describe("taking out what is over", () => {
  it("budgets below 0, says so before, and a repeat sends nothing", async () => {
    await create("Fun", refill("100", { keepExcess: false }));
    expect(await list({ categories: "Fun" })).toMatchObject({
      categories: [
        {
          wouldBudget: { cents: -5000 },
          automations: [{ keepExcess: false, wouldBudget: { cents: -5000 } }],
        },
      ],
      ifApplied: [
        {
          budgeted: { now: { cents: 0 }, after: { cents: -5000 } },
          toApply: { currentAmount: "0.00", newAmount: "-50.00" },
          short: null,
        },
      ],
    });
    const { lines } = await monthOf(r, JANUARY);
    expect(lines.get("Fun")).toMatchObject({ budgeted: { cents: 0 } });
    const args = await previewed("Fun");
    const answer = await r.call<BudgetedAnswer>(APPLY, args);
    expect(answer).toMatchObject({
      changed: true,
      categories: [
        {
          budgeted: from(0, -5000),
          balance: from(15000, 10000),
          negative: false,
        },
      ],
    });
    const { before, now } = answer.toBudget ?? from(0, 0);
    expect(now.cents - before.cents).toBe(5000);

    const sent = await r.messages();
    expect(await r.call<BudgetedAnswer>(APPLY, args)).toMatchObject({
      changed: false,
      categories: [{ budgeted: from(-5000, -5000) }],
    });
    // Asked again from what it has now, it is still the same amount.
    const again = await previewed("Fun");
    expect(again.categories).toMatchObject([
      { currentAmount: "-50.00", newAmount: "-50.00" },
    ]);
    expect(await r.call<BudgetedAnswer>(APPLY, again)).toMatchObject({
      changed: false,
    });
    expect(await r.messages()).toBe(sent);
  });

  it("replaces an amount budgeted before it", async () => {
    await r.call(SET, {
      month: JANUARY,
      categories: [{ category: "Fun", currentAmount: "-50", amount: "20" }],
    });
    expect(
      await r.call<BudgetedAnswer>(APPLY, await previewed("Fun")),
    ).toMatchObject({ categories: [{ budgeted: from(2000, -5000) }] });
  });

  it("adds up with the category's others, which it caps", async () => {
    await create("Holiday", {
      kind: "fixed-amount",
      amount: "30",
      starting: "2027-01-01",
    });
    const partsWith = async (amount: string, keepExcess: boolean) => {
      const automation = refill(amount, { keepExcess });
      const { categories } = await list({
        tryNew: { category: "Holiday", automation },
      });
      const [found] = categories;
      const parts = found?.automations.map((it) => it.wouldBudget?.cents);
      return [found?.wouldBudget?.cents, parts];
    };
    expect(await partsWith("100", false)).toEqual([-5000, [0, -5000]]);
    expect(await partsWith("100", true)).toEqual([0, [0, 0]]);
    expect(await partsWith("180", true)).toEqual([3000, [1500, 1500]]);
  });
});

describe("made in Actual", () => {
  it("is one, wherever its two are, and the rest stays byte for byte", async () => {
    await storeInActual("mixed", [REFILL, MINE, LIMIT]);
    const currentAutomations = await idsIn("Mixed");
    expect(await linesOf("Mixed")).toMatchObject([
      { kind: "refill-up-to", wouldBudget: { cents: 10000 } },
      { kind: "unknown", stored: MINE },
    ]);
    await r.call<Made>(DELETE, {
      category: "Mixed",
      automation: currentAutomations[0],
      currentAutomations,
    });
    expect(await storedOf("mixed")).toBe(JSON.stringify([MINE]));
    await create("Mixed", refill("100", { keepExcess: false }));
    expect(await storedOf("mixed")).toMatch(
      JSON.stringify([MINE]).slice(0, -1),
    );
    expect(await linesOf("Mixed")).toMatchObject([
      { kind: "unknown" },
      { kind: "refill-up-to" },
    ]);
  });

  it("is two when Actual has two refills, until one is deleted", async () => {
    const second = { ...REFILL, priority: 2 };
    await storeInActual("gifts", [LIMIT, REFILL, second]);
    const lines = await linesOf("Gifts");
    expect(lines).toMatchObject([
      { kind: "balance-cap", stored: LIMIT },
      { kind: "refill-to-cap", stored: REFILL },
      { kind: "refill-to-cap", stored: second },
    ]);
    const currentAutomations = lines.map(({ id }) => id);
    const args = {
      category: "Gifts",
      automation: currentAutomations[2],
      currentAutomations,
    };
    const left = { now: { automations: [{ kind: "refill-up-to" }] } };
    expect(await r.call<Made>(DELETE, args)).toMatchObject({
      ...left,
      deleted: { stored: second },
    });
    expect(await r.call<Made>(DELETE, args)).toMatchObject({
      ...left,
      deleted: null,
    });
  });

  it.each<[string, readonly StoredAutomation[], readonly string[], RegExp]>([
    ["a limit alone", [LIMIT], ["balance-cap"], /by its `balance-cap`/],
    [
      "a refill alone",
      [REFILL],
      ["refill-to-cap"],
      /a `refill-to-cap` already/,
    ],
    [
      "one with a field it doesn't know",
      [{ ...LIMIT, more: 1 }, REFILL],
      ["balance-cap", "refill-to-cap"],
      /by its `balance-cap`/,
    ],
    [
      "a limit inside another",
      [
        {
          directive: "template",
          type: "simple",
          monthly: 5,
          limit: { amount: 90, period: "monthly", hold: true },
          priority: 1,
        },
      ],
      ["fixed-amount"],
      /by its `fixed-amount`/,
    ],
    [
      "a refill already",
      [LIMIT, REFILL],
      ["refill-up-to"],
      /by its `refill-up-to`/,
    ],
  ])(
    "%s is shown, and leaves room for no refill",
    async (_, stored, kinds, why) => {
      await storeInActual("clothes", stored);
      expect((await linesOf("Clothes")).map(({ kind }) => kind)).toEqual(kinds);
      const text = await storedOf("clothes");
      const automation = refill("50");
      expect(
        await refused(LIST, { tryNew: { category: "Clothes", automation } }),
      ).toMatch(why);
      expect(
        await refused(CREATE, {
          category: "Clothes",
          automation,
          currentAutomations: await idsIn("Clothes"),
        }),
      ).toMatch(why);
      expect(await storedOf("clothes")).toBe(text);
    },
  );

  it("says that weeks from no day can't be worked out", async () => {
    await storeInActual("clothes", [{ ...LIMIT, period: "weekly" }, REFILL]);
    expect(await list({ categories: "Clothes" })).toMatchObject({
      categories: [
        {
          wouldBudget: null,
          problem: expect.stringMatching(/can't work them out/),
          automations: [{ kind: "balance-cap" }, { kind: "refill-to-cap" }],
        },
      ],
      ifApplied: null,
    });
  });
});

it.each<[string, string, object, RegExp]>([
  [
    "weeks from no day",
    "Fuel",
    refill("5", { unit: "week" }),
    /needs `starting`/,
  ],
  [
    "a day for the month",
    "Fuel",
    refill("5", { starting: "2027-01-02" }),
    /leave it out/,
  ],
  ["nothing to fill up to", "Fuel", refill("0"), /more than 0/],
  [
    "taking all out before the weeks begin",
    "Fuel",
    refill("5", { unit: "week", starting: "2040-01-07", keepExcess: false }),
    /can't be after this month/,
  ],
  ["income", "Salary", refill("5"), /To Budget/],
])("refuses %s, and saves nothing", async (_, category, automation, why) => {
  const args = { category, automation, currentAutomations: [] };
  expect(await refused(CREATE, args)).toMatch(why);
  expect(await refused(LIST, { tryNew: { category, automation } })).toMatch(
    why,
  );
});

it.each([
  ["never reached Actual", () => proxy.refuse(), true],
  ["reached it, its answer lost", () => proxy.releaseLosingAnswer(), false],
] as const)(
  "makes a change that %s once, when it is repeated",
  async (_, end, madeByRepeat) => {
    const make = {
      category: "Pets",
      automation: refill("80", { keepExcess: false }),
      currentAutomations: [],
    };
    expect(await cutShort(r, proxy, CREATE, make, end)).toContain(
      "write-unconfirmed",
    );
    const { created, now } = await r.call<Made>(CREATE, make);
    expect(created).toBe(madeByRepeat);
    const currentAutomations = now.automations.map(({ id }) => id);
    expect(currentAutomations).toHaveLength(1);

    const set = await previewed("Pets");
    expect(set.categories).toMatchObject([{ newAmount: "-20.00" }]);
    expect(await cutShort(r, proxy, APPLY, set, end)).toContain(
      "write-unconfirmed",
    );
    expect((await r.call<BudgetedAnswer>(APPLY, set)).changed).toBe(
      madeByRepeat,
    );
    await r.call(SET, {
      month: JANUARY,
      categories: [{ category: "Pets", currentAmount: "-20", amount: "0" }],
    });

    const remove = {
      category: "Pets",
      automation: currentAutomations[0],
      currentAutomations,
    };
    expect(await cutShort(r, proxy, DELETE, remove, end)).toContain(
      "write-unconfirmed",
    );
    const removed = await r.call<Made>(DELETE, remove);
    expect(removed.deleted === null).toBe(!madeByRepeat);
    expect(removed.now.automations).toEqual([]);
    expect(await storedOf("pets")).toBeNull();
  },
);

it("counts a week that began in December in both months", async () => {
  // Mondays: the 28th in December, and the 4th, 11th, 18th and 25th.
  const automation = refill("10", { unit: "week", starting: "2026-12-28" });
  const tryNew = { category: "Fuel", automation };
  for (const [month, cents] of [
    ["2026-12", 1000],
    [JANUARY, 4000],
  ] as const) {
    expect((await list({ month, tryNew })).categories).toMatchObject([
      { wouldBudget: { cents } },
    ]);
  }
});

// Last: what it takes out in November is missing in January.
it("caps a month before the weeks begin at 0, and takes all out if asked", async () => {
  const month = "2026-11";
  const weekly = (keepExcess: boolean) =>
    refill("400", { unit: "week", starting: "2026-12-07", keepExcess });
  const kept = { category: "Holiday", automation: weekly(true) };
  // Its 30.00 every month began in January: one from November is beside it.
  await create("Holiday", {
    kind: "fixed-amount",
    amount: "25",
    starting: "2026-11-01",
  });
  expect((await list({ month, tryNew: kept })).categories).toMatchObject([
    {
      wouldBudget: { cents: 0 },
      automations: [0, 0, 0].map((cents) => ({ wouldBudget: { cents } })),
    },
  ]);
  await create("Holiday", weekly(false));
  const { categories, ifApplied } = await list({
    month,
    categories: "Holiday",
  });
  expect(categories).toMatchObject([
    {
      wouldBudget: { cents: -15000 },
      automations: [0, 0, -15000].map((cents) => ({ wouldBudget: { cents } })),
    },
  ]);
  const args = { month, categories: ifApplied?.map((it) => it.toApply) };
  expect(args.categories).toMatchObject([{ newAmount: "-150.00" }]);
  expect(await r.call<BudgetedAnswer>(APPLY, args)).toMatchObject({
    changed: true,
    categories: [{ budgeted: from(0, -15000), balance: from(15000, 0) }],
  });
  expect(await r.call<BudgetedAnswer>(APPLY, args)).toMatchObject({
    changed: false,
  });
});
