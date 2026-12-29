// Seeing, creating, deleting and applying budget automations in an envelope
// budget, through MCP against the real Actual: what changes and nothing else,
// what is refused, and that a repeat is safe. User R's envelope budget is
// this file's alone. Each kind's amounts are automations-contract.test.ts's.

import * as api from "@actual-app/api";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { StoredAutomation } from "../../src/actual/automation-terms.js";
import { ENV } from "../../src/config.js";
import { type HoldProxy, startHoldProxy } from "../harness/hold-proxy.js";
import { type BudgetedAnswer, from, monthOf } from "./budgeted.js";
import { context, heldDuring } from "./helpers.js";
import { inActual } from "./in-actual.js";
import { leakedSecrets, loggedText, logLines } from "./mcp.js";
import { cutShort, type Writer, writer } from "./writes.js";

type Args = Record<string, unknown>;

const NOVEMBER = "2026-11";
const LIST = "list_budget_automations";
const CREATE = "create_budget_automation";
const DELETE = "delete_budget_automation";
const APPLY = "apply_budget_automations";

const { userR, serverUrl } = context();
const idOf = (key: string) => userR.categoryIds[key] as string;

interface Line {
  readonly id: string;
  readonly kind: string;
  readonly priority: number | null;
  readonly wouldBudget?: { readonly cents: number } | null;
}
interface Category {
  readonly category: { readonly name: string };
  readonly automations: readonly Line[];
  readonly wouldBudget: { readonly cents: number } | null;
  readonly problem: string | null;
}
interface Listed {
  readonly shownInActual: boolean;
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
  await inActual(userR, async (library) => {
    await library.send("notes-save", {
      id: idOf("noted"),
      note: "Eating out\n#template 30",
    });
  });
  r = await writer(userR, { [ENV.serverUrl]: proxy.url });
});
afterAll(async () => {
  await r?.server.close();
  await proxy?.close();
});

const list = (args: Args = {}) =>
  r.call<Listed>(LIST, { month: NOVEMBER, ...args });
const idsIn = async (category: string) => {
  const { categories } = await list({ categories: category });
  return categories.flatMap((it) => it.automations.map(({ id }) => id));
};
const apply = (month: string, ...categories: [string, string, string][]) => ({
  month,
  categories: categories.map(([category, currentAmount, newAmount]) => ({
    category,
    currentAmount,
    newAmount,
  })),
});
/** What the list gives to apply those categories with. */
const previewed = async (...categories: string[]) => {
  const { ifApplied } = await list({ categories });
  return {
    month: NOVEMBER,
    categories: (ifApplied ?? []).map(({ toApply }) => toApply),
  };
};
const fixed = (amount: string) => ({
  kind: "fixed-amount",
  amount,
  starting: "2026-11-01",
});

/** Refused, with Actual's server as it was. */
async function refused(tool: string, args: Args): Promise<string> {
  const before = await r.messages();
  const said = await r.refused(tool, args);
  expect(await r.messages()).toBe(before);
  return said;
}

/** All that Actual stores of each category's automations, by its name. */
const storedNow = () =>
  inActual(userR, async () => {
    const { data } = (await api.aqlQuery(
      api
        .q("categories")
        .select(["name", "goal_def", "template_settings", "cleanup_def"]),
    )) as { data: { name: string }[] };
    return Object.fromEntries(data.map(({ name, ...rest }) => [name, rest]));
  });

const storeInActual = (key: string, templates: readonly StoredAutomation[]) =>
  inActual(userR, (library) =>
    library.send("budget/set-category-automations", {
      categoriesWithTemplates: [
        { id: idOf(key), templates: templates as never },
      ],
      source: "ui",
    }),
  );

it("shows what one would budget before it is created, and saves nothing", async () => {
  const before = await r.messages();
  const { categories } = await list({
    tryNew: { category: "Food", automation: fixed("200") },
  });
  expect(categories).toMatchObject([
    {
      category: { name: "Food" },
      wouldBudget: { cents: 20000 },
      automations: [{ kind: "fixed-amount", wouldBudget: { cents: 20000 } }],
    },
  ]);
  expect(await r.messages()).toBe(before);
  expect((await list()).categories).toMatchObject([
    { category: { name: "Noted" }, keptIn: "notes" },
  ]);
});

it("creates one with the feature off in Actual, once, and budgets nothing", async () => {
  const stored = await storedNow();
  const month = await monthOf(r, NOVEMBER);
  const args = {
    category: "Food",
    automation: fixed("200"),
    currentAutomations: [],
  };
  const answer = await r.call<Made>(CREATE, args);
  expect(answer).toMatchObject({
    created: true,
    shownInActual: false,
    now: { automations: [{ kind: "fixed-amount", priority: 1 }] },
  });
  const { Food, ...others } = await storedNow();
  const { Food: _, ...othersBefore } = stored;
  expect(others).toEqual(othersBefore);
  expect(Food).toMatchObject({ template_settings: { source: "ui" } });
  expect(await monthOf(r, NOVEMBER)).toEqual(month);

  const sent = await r.messages();
  expect(await r.call<Made>(CREATE, args)).toMatchObject({
    created: false,
    now: answer.now,
  });
  expect(await r.messages()).toBe(sent);
});

it("says that Actual shows them once both of its settings are on", async () => {
  await inActual(userR, async (library) => {
    for (const flag of ["goalTemplatesEnabled", "goalTemplatesUIEnabled"]) {
      await library.send("preferences/save", {
        id: `flags.${flag}` as never,
        value: "true",
      });
    }
  });
  expect(await list()).toMatchObject({ shownInActual: true });
});

it("creates one of each kind in a category, in order, at one priority", async () => {
  // As if made in Actual, before the others: they must share its priority.
  await storeInActual("bills", [
    {
      directive: "template",
      type: "by",
      amount: 120,
      month: "2031-01",
      priority: 4,
    },
  ]);
  const kinds = [
    { kind: "cover-schedule", schedule: "Insurance" },
    {
      kind: "save-by-date",
      amount: "510",
      month: "2031-01",
      repeatsEveryMonths: 12,
    },
    fixed("10"),
  ];
  for (const automation of kinds) {
    await r.call<Made>(CREATE, {
      category: "Bills",
      automation,
      currentAutomations: await idsIn("Bills"),
    });
  }
  const { categories } = await list({ categories: "Bills" });
  expect(categories[0]).toMatchObject({
    problem: null,
    automations: [
      { kind: "save-by-date", priority: 4, repeatsEveryMonths: null },
      { kind: "cover-schedule", priority: 4, schedule: { name: "Insurance" } },
      { kind: "save-by-date", priority: 4, repeatsEveryMonths: 12 },
      { kind: "fixed-amount", priority: 1, wouldBudget: { cents: 1000 } },
    ],
  });
});

const AUTOMATION = fixed("5");
it.each<[string, string, Args, RegExp]>([
  [
    "one for notes",
    CREATE,
    { category: "Noted" },
    /lines in its notes.*moves them in Actual/,
  ],
  ["one for another list", CREATE, { category: "Food" }, /changed-since/],
  ["one for income", CREATE, { category: "Salary" }, /To Budget/],
  [
    "one for a schedule that is over",
    CREATE,
    {
      category: "Fun",
      automation: { kind: "cover-schedule", schedule: "Old rent" },
    },
    /is over/,
  ],
  [
    "one for a schedule that brings money in",
    CREATE,
    {
      category: "Fun",
      automation: { kind: "cover-schedule", schedule: "Bonus" },
    },
    /brings money in/,
  ],
  [
    "one for a schedule that isn't there",
    CREATE,
    {
      category: "Fun",
      automation: { kind: "cover-schedule", schedule: "Gym" },
    },
    /not-found/,
  ],
  [
    "one for a month that has passed",
    CREATE,
    {
      category: "Fun",
      automation: { kind: "save-by-date", amount: "5", month: "2026-10" },
    },
    /has passed/,
  ],
  [
    "a kind that Actual makes",
    CREATE,
    { category: "Fun", automation: { kind: "whatever-is-left" } },
    /automation/,
  ],
  [
    "deleting one of the notes'",
    DELETE,
    { category: "Noted", automation: "x", currentAutomations: ["x"] },
    /lines in its notes/,
  ],
  [
    "deleting from another list",
    DELETE,
    { category: "Food", automation: "x", currentAutomations: ["x", "y"] },
    /changed-since/,
  ],
])("refuses %s, and saves nothing", async (_, tool, args, why) => {
  const base =
    tool === CREATE ? { automation: AUTOMATION, currentAutomations: [] } : {};
  const said = await refused(tool, { ...base, ...args });
  expect(said).toMatch(why);
  // Never the budget's own text, which a model could take for ours.
  expect(said).not.toMatch(/Insurance|Eating out/);
});

it("refuses the very same automation twice in a category", async () => {
  expect(
    await refused(CREATE, {
      category: "Food",
      automation: fixed("200"),
      currentAutomations: await idsIn("Food"),
    }),
  ).toMatch(/very automation already/);
});

it("deletes one, once, and keeps one that only Actual makes", async () => {
  const mine = {
    directive: "template",
    type: "from-the-future",
    priority: 2,
    deep: { kept: [1, null] },
  };
  const other = {
    directive: "template",
    type: "average",
    numMonths: 3,
    priority: 1,
  };
  await storeInActual("clothes", [mine, other]);
  const before = await storedNow();
  const currentAutomations = await idsIn("Clothes");
  const args = {
    category: "Clothes",
    automation: currentAutomations[1],
    currentAutomations,
  };
  expect(await r.call<Made>(DELETE, args)).toMatchObject({
    deleted: { kind: "from-history", stored: other },
    now: { automations: [{ kind: "unknown", stored: mine }] },
  });
  expect(await storedNow()).toEqual({
    ...before,
    Clothes: { ...before.Clothes, goal_def: JSON.stringify([mine]) },
  });
  const sent = await r.messages();
  expect(await r.call<Made>(DELETE, args)).toMatchObject({ deleted: null });
  expect(await r.messages()).toBe(sent);
  // The last one leaves none.
  await r.call<Made>(DELETE, {
    category: "Clothes",
    automation: currentAutomations[0],
    currentAutomations: [currentAutomations[0]],
  });
  expect((await storedNow()).Clothes).toMatchObject({ goal_def: null });
});

describe("applying", () => {
  // 500.00, less the 15.00 of Pets: Food's 100.00 is there to share again.
  // Gifts asks for 100.00, Fun for 400.00 and Food for 200.00, and are given
  // it in that order, the budget's: a new category is its group's first.
  const NAMES = ["Food", "Fun", "Gifts"];
  const SET = apply(
    NOVEMBER,
    ["Food", "100", "0"],
    ["Fun", "0", "385"],
    ["Gifts", "0", "100"],
  );

  it("is told before what the money there is gives each together", async () => {
    for (const [category, amount] of [
      ["Fun", "400"],
      ["Gifts", "100"],
    ] as const) {
      await r.call<Made>(CREATE, {
        category,
        automation: fixed(amount),
        currentAutomations: [],
      });
    }
    const sent = await r.messages();
    const { categories, ifApplied } = await list({
      categories: NAMES,
    });
    // Alone each would have it all.
    expect(categories.map((it) => it.wouldBudget?.cents).sort()).toEqual([
      10000, 20000, 40000,
    ]);
    expect(ifApplied).toMatchObject([
      {
        budgeted: { now: { cents: 10000 }, after: { cents: 0 } },
        short: { cents: 20000 },
      },
      {
        budgeted: { now: { cents: 0 }, after: { cents: 38500 } },
        short: { cents: 1500 },
        toApply: {
          category: idOf("fun"),
          currentAmount: "0.00",
          newAmount: "385.00",
        },
      },
      {
        budgeted: { now: { cents: 0 }, after: { cents: 10000 } },
        short: null,
      },
    ]);
    expect(await r.messages()).toBe(sent);
  });

  it.each<[string, Args, RegExp]>([
    [
      "a stale amount",
      apply(NOVEMBER, ["Food", "100", "0"], ["Fun", "1", "385"]),
      /changed-since.*categories\[1\]/,
    ],
    [
      "another amount than they give",
      apply(NOVEMBER, ["Food", "100", "200"], ["Fun", "0", "385"]),
      /changed-since.*categories\[1\] would have \$400\.00/,
    ],
    [
      "one with none",
      apply(NOVEMBER, ["Food", "100", "0"], ["Pets", "15", "20"]),
      /categories\[1\] has no automations/,
    ],
    [
      "income",
      apply(NOVEMBER, ["Salary", "0", "5"]),
      /categories\[0\] is income/,
    ],
    [
      "one twice",
      apply(NOVEMBER, ["Food", "100", "0"], ["Food", "100", "0"]),
      /is there twice/,
    ],
    [
      "a month there isn't",
      apply("2099-01", ["Food", "100", "0"]),
      /no such month/,
    ],
  ])("refuses %s, and changes none", async (_, args, why) => {
    const before = await monthOf(r, NOVEMBER);
    expect(await refused(APPLY, args)).toMatch(why);
    expect(await monthOf(r, NOVEMBER)).toEqual(before);
  });

  it("saves nothing once income has changed what they give, and says what", async () => {
    const seen = await previewed(...NAMES);
    const before = await monthOf(r, NOVEMBER);
    const income = await inActual(userR, async () => {
      const account = userR.accountIds.checking as string;
      await api.addTransactions(account, [
        { date: "2026-11-10", amount: 2000, category: idOf("salary") },
      ]);
      const rows = await api.getTransactions(
        account,
        "2026-11-10",
        "2026-11-10",
      );
      return rows[0]?.id as string;
    });
    const said = await refused(APPLY, seen);
    expect(said).toMatch(/changed-since/);
    expect(said).toContain("categories[0] would have $5.00 (500 cents)");
    expect(said).toContain("categories[1] would have $400.00 (40000 cents)");
    expect(said).not.toContain("categories[2]");
    expect((await monthOf(r, NOVEMBER)).budgeted).toEqual(before.budgeted);
    // Asked again, they are the new ones.
    expect((await previewed(...NAMES)).categories).toMatchObject([
      { newAmount: "5.00" },
      { newAmount: "400.00" },
      { newAmount: "100.00" },
    ]);
    await inActual(userR, () => api.deleteTransaction(income));
    expect(await previewed(...NAMES)).toEqual(seen);
  });

  it("budgets just that, and changes nothing of any other", async () => {
    const stored = await storedNow();
    const before = await monthOf(r, NOVEMBER);
    const sent = await r.messages();
    const answer = await r.call<BudgetedAnswer>(
      APPLY,
      await previewed(...NAMES),
    );
    expect(answer).toMatchObject({
      changed: true,
      categories: [
        { category: { name: "Food" }, budgeted: from(10000, 0) },
        { category: { name: "Fun" }, budgeted: from(0, 38500) },
        { category: { name: "Gifts" }, budgeted: from(0, 10000), hidden: true },
      ],
      toBudget: from(38500, 0),
    });
    expect((await monthOf(r, NOVEMBER)).budgeted).toEqual({
      ...before.budgeted,
      Food: 0,
      Fun: 38500,
      Gifts: 10000,
    });
    // Food's row was there: its amount. The other two are new: a month, a
    // category and an amount each. No goal, nor anything of a category.
    expect(await r.messages()).toBe(sent + 7);
    // Applying in Actual would have written what it read in Noted's notes.
    expect(await storedNow()).toEqual(stored);

    const after = await r.messages();
    expect(await r.call<BudgetedAnswer>(APPLY, SET)).toMatchObject({
      changed: false,
      categories: [
        { budgeted: from(0, 0) },
        { budgeted: from(38500, 38500) },
        { budgeted: from(10000, 10000) },
      ],
    });
    expect(await r.messages()).toBe(after);

    // With one of them put back, the same amounts are still what they give.
    await r.call("update_budget_month_amounts", {
      month: NOVEMBER,
      categories: [{ category: "Gifts", currentAmount: "100", amount: "0" }],
    });
    expect(await r.call<BudgetedAnswer>(APPLY, SET)).toMatchObject({
      changed: true,
      categories: [
        { changed: false },
        { changed: false },
        { budgeted: from(0, 10000) },
      ],
    });
  });

  it("is what Actual itself sets for them together", async () => {
    const cells = await inActual(userR, async (library) => {
      await library.send("budget/apply-multiple-templates", {
        month: NOVEMBER,
        categoryIds: ["food", "fun", "gifts"].map(idOf),
      });
      const { categoryGroups } = await api.getBudgetMonth(NOVEMBER);
      return categoryGroups.flatMap(
        (group) =>
          (group.categories ?? []) as { name: string; budgeted: number }[],
      );
    });
    const now = new Map(cells.map(({ name, budgeted }) => [name, budgeted]));
    expect(["Food", "Fun", "Gifts"].map((name) => now.get(name))).toEqual([
      0, 38500, 10000,
    ]);
  });

  it("takes the lines of a category's notes, beyond the money with priority 0", async () => {
    expect(
      await r.call<BudgetedAnswer>(
        APPLY,
        apply(NOVEMBER, ["Noted", "0", "30"]),
      ),
    ).toMatchObject({
      categories: [{ budgeted: from(0, 3000) }],
      toBudget: from(0, -3000),
    });
  });

  it("refuses one whose schedule is gone, which can then be deleted", async () => {
    await r.call<Made>(CREATE, {
      category: "Mixed",
      automation: { kind: "cover-schedule", schedule: "Insurance" },
      currentAutomations: [],
    });
    await inActual(userR, async (library) => {
      const schedules = await api.getSchedules();
      const { id } = schedules.find(({ name }) => name === "Insurance") ?? {};
      await library.send("schedule/delete", { id: id as string });
    });
    const { categories, ifApplied } = await list({ categories: "Mixed" });
    expect(ifApplied).toBeNull();
    expect(categories).toMatchObject([
      {
        wouldBudget: null,
        problem: expect.stringMatching(/schedule that was deleted/),
        automations: [{ kind: "cover-schedule", schedule: null }],
      },
    ]);
    expect(await refused(APPLY, apply(NOVEMBER, ["Mixed", "0", "5"]))).toMatch(
      /categories\[0\] has an automation for a schedule that is gone/,
    );
    const currentAutomations = await idsIn("Mixed");
    expect(
      await r.call<Made>(DELETE, {
        category: "Mixed",
        automation: currentAutomations[0],
        currentAutomations,
      }),
    ).toMatchObject({ now: { automations: [], problem: null } });
  });

  it("says of a schedule that is over that Actual budgets for it still", async () => {
    const over = await inActual(userR, () => api.getSchedules());
    await storeInActual("mixed", [
      {
        directive: "template",
        type: "schedule",
        name: "Old rent",
        scheduleId: over.find(({ name }) => name === "Old rent")?.id,
        priority: 1,
      },
    ]);
    const { categories } = await list({ categories: "Mixed" });
    expect(categories).toMatchObject([
      {
        problem: null,
        wouldBudget: { cents: 10000 },
        automations: [
          { schedule: { name: "Old rent" }, scheduleCompleted: true },
        ],
      },
    ]);
  });

  it("leaves what there is when the only one is over, and says so before", async () => {
    await storeInActual("trip", [
      {
        directive: "template",
        type: "by",
        amount: 50,
        month: "2026-10",
        priority: 1,
      },
    ]);
    await r.call("update_budget_month_amounts", {
      month: NOVEMBER,
      categories: [{ category: "Holiday", currentAmount: "0", amount: "3" }],
    });
    expect(await list({ categories: "Holiday" })).toMatchObject({
      categories: [
        { wouldBudget: { cents: 300 }, automations: [{ over: true }] },
      ],
      ifApplied: [{ budgeted: { now: { cents: 300 }, after: { cents: 300 } } }],
    });
    // And not 0, the part it has in it.
    expect(
      await refused(APPLY, apply(NOVEMBER, ["Holiday", "3", "0"])),
    ).toContain("categories[0] would have $3.00");
  });

  it("says which can't share a category, made so in Actual", async () => {
    const by = {
      directive: "template",
      type: "by",
      amount: 5,
      month: "2031-01",
    };
    await storeInActual("mixed", [
      { ...by, priority: 1 },
      { ...by, priority: 2 },
    ]);
    expect(await refused(APPLY, apply(NOVEMBER, ["Mixed", "0", "5"]))).toMatch(
      /different priorities/,
    );
  });
});

const LOST = [
  ["never reached Actual", "2027-01", () => proxy.refuse(), true],
  [
    "reached it, its answer lost",
    "2027-02",
    () => proxy.releaseLosingAnswer(),
    false,
  ],
] as const;

it.each(LOST)(
  "says that a change that %s may be saved, and a repeat makes it once",
  async (_, month, end, madeByRepeat) => {
    const currentAutomations = await idsIn("Pets");
    const create = {
      category: "Pets",
      automation: { kind: "save-by-date", amount: "12", month },
      currentAutomations,
    };
    expect(await cutShort(r, proxy, CREATE, create, end)).toContain(
      "write-unconfirmed",
    );
    const { created, now } = await r.call<Made>(CREATE, create);
    expect(created).toBe(madeByRepeat);
    const ids = now.automations.map(({ id }) => id);
    expect(ids).toHaveLength(currentAutomations.length + 1);

    // With priority 0, budgeted whatever there is.
    const set = apply(month, ["Noted", "0", "30"]);
    expect(await cutShort(r, proxy, APPLY, set, end)).toContain(
      "write-unconfirmed",
    );
    expect((await r.call<BudgetedAnswer>(APPLY, set)).changed).toBe(
      madeByRepeat,
    );

    const remove = {
      category: "Pets",
      automation: ids.at(-1),
      currentAutomations: ids,
    };
    expect(await cutShort(r, proxy, DELETE, remove, end)).toContain(
      "write-unconfirmed",
    );
    const removed = await r.call<Made>(DELETE, remove);
    expect(removed.deleted === null).toBe(!madeByRepeat);
    expect(removed.now.automations.map(({ id }) => id)).toEqual(
      currentAutomations,
    );
  },
);

it("doesn't say that it created one when another list was saved meanwhile", async () => {
  const { held } = proxy.holdNextChange();
  const create = {
    category: "Pets",
    automation: fixed("7"),
    currentAutomations: await idsIn("Pets"),
  };
  // Held only from here: reading sends no change.
  const answering = r.refused(CREATE, create);
  await heldDuring(held, answering);
  await storeInActual("pets", [{ type: "average", numMonths: 2, priority: 1 }]);
  proxy.release();
  expect(await answering).toContain("write-unconfirmed");
  expect(await refused(CREATE, create)).toMatch(/changed-since/);
});

it("logged each by its category's id, and nothing of what was asked", () => {
  const text = r.server.stderr();
  const writes = logLines(text).filter((line) => line.event === "write");
  expect(writes[0]).toMatchObject({
    tool: CREATE,
    outcome: "ok",
    ids: [idOf("food")],
  });
  expect(writes.find(({ tool }) => tool === APPLY)).toMatchObject({
    outcome: "ok",
    ids: [idOf("food"), idOf("fun"), idOf("gifts")],
  });
  const said = loggedText(text);
  for (const word of ["Food", "Insurance", NOVEMBER, "38500", "$"]) {
    expect(said).not.toContain(word);
  }
  expect(leakedSecrets(text, [userR.apiKey])).toEqual([]);
  expect(r.server.stdoutProblems()).toEqual([]);
});
