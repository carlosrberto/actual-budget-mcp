// Budget automations are an experimental feature of Actual, and this server
// uses commands and a stored shape that Actual documents nowhere (decision
// 0046). So these tests hold the installed version of Actual to what was read
// of it, against the real one: when an update of it breaks one, the test's
// name says what changed. src/actual/automation-engine.test.ts says so of the
// library's text, without Actual. User R's budget of kinds is this file's.

import * as api from "@actual-app/api";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { automationsIn } from "../../src/actual/automation-list.js";
import {
  automationId,
  KIND_OF_TYPE,
  type StoredAutomation,
  storedFrom,
} from "../../src/actual/automation-terms.js";
import type {
  AutomationTerms,
  AutomationUnit,
} from "../../src/actual/types.js";
import { context } from "./helpers.js";
import { inActual } from "./in-actual.js";
import { toolRunner } from "./tools.js";
import { type Writer, writer } from "./writes.js";

const MONTH = "2026-11";
const { userRKinds: person } = context();
const idOf = (key: string) => person.categoryIds[key] as string;

type Library = Awaited<ReturnType<typeof api.init>>;

const template = (type: string, more: object, priority: number | null = 1) =>
  ({ directive: "template", type, priority, ...more }) as StoredAutomation;

/** A list for each category, as Actual's app stores it, and what it asks. */
const KINDS: Readonly<
  Record<string, { list: readonly StoredAutomation[]; asks: number }>
> = {
  simple: { list: [template("simple", { monthly: 30 })], asks: 3000 },
  periodic: {
    list: [
      template("periodic", {
        amount: 400.5,
        period: { period: "month", amount: 1 },
        starting: "2026-10-01",
      }),
    ],
    asks: 40050,
  },
  // Five Mondays.
  weekly: {
    list: [
      template("periodic", {
        amount: 10,
        period: { period: "week", amount: 1 },
        starting: "2026-11-02",
      }),
    ],
    asks: 5000,
  },
  // Twelve months, November to October, both counted.
  by: {
    list: [
      template("by", {
        amount: 1200,
        month: "2027-10",
        annual: true,
        repeat: 1,
      }),
    ],
    asks: 10000,
  },
  // Six, to April.
  spend: {
    list: [
      template("spend", { amount: 600, month: "2027-04", from: "2027-02" }),
    ],
    asks: 10000,
  },
  // 5100.00 on 2031-01-15: 51 months.
  schedule: {
    list: [template("schedule", { name: "Insurance", full: false })],
    asks: 10000,
  },
  percentage: {
    list: [
      template("percentage", {
        percent: 10,
        previous: false,
        category: "all income",
      }),
    ],
    asks: 20000,
  },
  average: { list: [template("average", { numMonths: 1 })], asks: 6000 },
  weeklyAverage: {
    list: [template("weeklyAverage", { numWeeks: 4, weekday: "monday" })],
    asks: 0,
  },
  copy: { list: [template("copy", { lookBack: 1 })], asks: 7000 },
  refill: {
    list: [
      template("limit", { amount: 90, period: "monthly", hold: false }, null),
      template("refill", {}),
    ],
    asks: 9000,
  },
  // It asks for nothing: what is budgeted stays.
  goal: {
    list: [{ directive: "goal", type: "goal", amount: 1000 }],
    asks: 2500,
  },
};

const UNKNOWN = [
  template("from-the-future", { shape: { deep: [1, null, "é"] }, amount: 5 }),
  template("periodic", {
    amount: 20,
    period: { period: "month", amount: 1 },
    starting: "2026-10-01",
    newField: true,
  }),
];

const store = (library: Library, key: string, list: readonly object[]) =>
  library.send("budget/set-category-automations", {
    categoriesWithTemplates: [{ id: idOf(key), templates: list as never }],
    source: "ui",
    month: MONTH,
  });

const stored = async (library: Library, key: string) => {
  const all = await library.send("budget/get-category-automations", idOf(key));
  return all[idOf(key)] as unknown as StoredAutomation[] | undefined;
};

interface Shown {
  readonly shownInActual: boolean;
  readonly categories: readonly {
    readonly category: { readonly name: string };
    readonly keptIn: string;
    readonly noteLines: readonly string[];
    readonly automations: readonly Record<string, unknown>[];
    readonly wouldBudget: { readonly cents: number } | null;
    readonly problem: string | null;
  }[];
}

let r: Writer;
beforeAll(async () => {
  await inActual(person, async (library) => {
    for (const [key, { list }] of Object.entries(KINDS)) {
      await store(library, key, list);
    }
    await store(library, "unknown", UNKNOWN);
    await store(library, "remainder", [
      template("remainder", { weight: 1 }, null),
    ]);
    await library.send("notes-save", {
      id: idOf("notes"),
      note: "Eating out\n#template 30\n",
    });
  });
  r = await writer(person);
});
afterAll(async () => {
  await r?.server.close();
});

const listed = async (args: object = {}) => {
  const answer = await r.call<Shown>("list_budget_automations", {
    month: MONTH,
    ...args,
  });
  return {
    ...answer,
    of: new Map(
      answer.categories.map((it) => [it.category.name.toLowerCase(), it]),
    ),
  };
};

it("has a category for every type of automation that is known here", () => {
  const types = [...Object.values(KINDS).flatMap(({ list }) => list)].map(
    ({ type }) => type,
  );
  expect(new Set([...types, "remainder"])).toEqual(
    new Set(Object.keys(KIND_OF_TYPE)),
  );
});

describe("Actual's engine budgets the exact amount of each kind", () => {
  it.each(Object.entries(KINDS))("%s", async (key, { list, asks }) => {
    const [ran, applied] = await inActual(person, async (library) => {
      const dry = await library.send("budget/dry-run-category-template", {
        month: MONTH,
        categoryId: idOf(key),
        templates: [...list] as never,
      });
      await library.send("budget/apply-multiple-templates", {
        month: MONTH,
        categoryIds: [idOf(key)],
      });
      const { categoryGroups } = await api.getBudgetMonth(MONTH);
      const now = categoryGroups
        .flatMap((group) => (group.categories ?? []) as { id: string }[])
        .find(({ id }) => id === idOf(key)) as { budgeted?: number };
      return [dry, now.budgeted];
    });
    expect(ran, "what budget/dry-run-category-template answers").toMatchObject({
      budgeted: asks,
      errors: [],
    });
    expect(ran.perTemplate, "a part for each automation").toHaveLength(
      list.length,
    );
    expect(applied, "what budget/apply-multiple-templates sets").toBe(asks);
  });
});

it("lists each kind by its name, with the same amount", async () => {
  const { of } = await listed();
  for (const [key, { list, asks }] of Object.entries(KINDS)) {
    const name = key === "weeklyAverage" ? "weekly average" : key;
    const shown = of.get(name);
    expect(shown, key).toMatchObject({
      keptIn: "automations",
      problem: null,
      wouldBudget: { cents: asks },
    });
    expect(shown?.automations.map(({ kind }) => kind)).toEqual(
      key === "refill"
        ? ["refill-up-to"]
        : list.map(({ type }) => KIND_OF_TYPE[String(type)]),
    );
  }
  expect(of.get("notes")).toMatchObject({
    keptIn: "notes",
    noteLines: ["#template 30"],
    automations: [],
    wouldBudget: { cents: 3000 },
  });
});

it("shows a kind, and a field, that it doesn't know, as they are stored", async () => {
  const { of } = await listed();
  const [future, odd] = of.get("unknown")?.automations ?? [];
  expect(future).toMatchObject({ kind: "unknown", stored: UNKNOWN[0] });
  expect(odd).toMatchObject({ kind: "fixed-amount", stored: UNKNOWN[1] });
  expect(odd).not.toHaveProperty("amount");
});

describe("Actual works a limit and its refill out as this server says", () => {
  // Copy had 70.00 budgeted in October, and spent none of it.
  const limit = (amount: number, more: object = {}) =>
    template(
      "limit",
      { amount, period: "monthly", hold: false, ...more },
      null,
    );
  const refill = template("refill", {});
  const fixed = (amount: number, priority: number, more: object = {}) =>
    template("simple", { monthly: amount, ...more }, priority);
  const weekly = (start: string, more: object = {}) =>
    limit(20, { period: "weekly", start, ...more });

  const CASES: readonly [
    string,
    readonly StoredAutomation[],
    number,
    readonly number[],
  ][] = [
    ["fills up what is missing", [limit(90), refill], 2000, [0, 2000]],
    ["the same in the other order", [refill, limit(90)], 2000, [2000, 0]],
    [
      "takes out what is over, and says so of no template",
      [limit(50), refill],
      -2000,
      [0, 0],
    ],
    ["keeps it with `hold`", [limit(50, { hold: true }), refill], 0, [0, 0]],
    [
      "takes it out when no `hold` is stored",
      [limit(50, { hold: undefined }), refill],
      -2000,
      [0, 0],
    ],
    [
      "caps the others, a lower priority first",
      [fixed(15, 0), limit(90), refill],
      2000,
      [1500, 0, 500],
    ],
    [
      "shares by what each asks at one priority",
      [fixed(20, 1), limit(90), refill],
      2000,
      [1000, 0, 1000],
    ],
    [
      "runs no other once it is met",
      [fixed(15, 0), limit(50), refill],
      -2000,
      [0, 0, 0],
    ],
    // November 2026 has five Mondays, and four Tuesdays.
    [
      "counts each week from a day in the past",
      [weekly("2026-01-05"), refill],
      3000,
      [0, 3000],
    ],
    ["counts four", [weekly("2026-01-06"), refill], 1000, [0, 1000]],
    [
      "counts from the first of the month",
      [weekly("2026-11-01"), refill],
      3000,
      [0, 3000],
    ],
    [
      "counts the last day alone",
      [weekly("2026-11-30"), refill],
      -5000,
      [0, 0],
    ],
    [
      "never runs a refill with a null priority",
      [limit(90), { ...refill, priority: null }],
      0,
      [0, 0],
    ],
    [
      "nor one with none",
      [limit(90), { ...refill, priority: undefined }],
      0,
      [0, 0],
    ],
    [
      "counts only from a day in the month",
      [weekly("2026-11-09"), refill],
      1000,
      [0, 1000],
    ],
    [
      "is 0 before the weeks begin",
      [weekly("2026-12-07"), refill],
      -7000,
      [0, 0],
    ],
    [
      "is 0 before then, and `hold` keeps it",
      [weekly("2026-12-07", { hold: true }), refill],
      0,
      [0, 0],
    ],
    [
      "has 30 days by the day",
      [limit(3, { period: "daily" }), refill],
      2000,
      [0, 2000],
    ],
    ["does nothing with a limit alone and room in it", [limit(90)], 0, [0]],
    ["takes out what is over with a limit alone", [limit(50)], -2000, [0]],
    [
      "fills up twice as once",
      [limit(90), refill, { ...refill }],
      2000,
      [0, 1000, 1000],
    ],
  ];
  const run = (list: readonly StoredAutomation[]) =>
    inActual(person, (library) =>
      library.send("budget/dry-run-category-template", {
        month: MONTH,
        categoryId: idOf("copy"),
        templates: [...list] as never,
      }),
    );

  it.each(CASES)("%s", async (_, list, budgeted, perTemplate) => {
    expect(await run(list)).toMatchObject({
      budgeted,
      perTemplate,
      errors: [],
    });
  });

  it.each<[string, readonly StoredAutomation[], RegExp]>([
    [
      "weeks from no day",
      [limit(20, { period: "weekly" }), refill],
      /start date/,
    ],
    ["two limits", [limit(90), limit(80), refill], /Only one/],
    [
      "another inside an automation",
      [
        limit(90),
        refill,
        fixed(5, 1, { limit: { amount: 80, period: "monthly", hold: true } }),
      ],
      /Only one/,
    ],
  ])("refuses %s", async (_, list, why) => {
    const { errors } = await run(list);
    expect(errors, "Actual takes it now: see decision 0050").toHaveLength(1);
    expect(errors[0]).toMatch(why);
  });
});

it("asks for the debt too where the category rolls it over, and only there", async () => {
  // Average had nothing budgeted in October, and 60.00 spent.
  const list = [
    template("limit", { amount: 90, period: "monthly", hold: false }, null),
    template("refill", {}),
  ];
  const asks = await inActual(person, async (library) => {
    const id = idOf("average");
    const ask = async () => {
      const { budgeted } = await library.send(
        "budget/dry-run-category-template",
        { month: MONTH, categoryId: id, templates: list as never },
      );
      return budgeted;
    };
    const apart = await ask();
    await api.setBudgetCarryover("2026-10", id, true);
    const rolled = await ask();
    await api.setBudgetCarryover("2026-10", id, false);
    return [apart, rolled, await ask()];
  });
  expect(asks).toEqual([9000, 15000, 9000]);
});

it("rounds what a refill adds when decimals are hidden", async () => {
  // Copy has 70.00 left over: 20.55 is missing.
  const list = [
    template("limit", { amount: 90.55, period: "monthly", hold: false }, null),
    template("refill", {}),
  ];
  const ran = await inActual(person, async (library) => {
    const hide = (value: string) =>
      library.send("preferences/save", { id: "hideFraction", value });
    await hide("true");
    const answer = await library.send("budget/dry-run-category-template", {
      month: MONTH,
      categoryId: idOf("copy"),
      templates: list as never,
    });
    await hide("false");
    return answer;
  });
  expect(ran).toMatchObject({ budgeted: 2100, perTemplate: [0, 2100] });
});

describe("what is stored here is what Actual's own code reads and writes", () => {
  const fixed = (
    amount: number,
    every: number,
    unit: AutomationUnit,
    starting: string,
  ) => ({ kind: "fixed-amount", amount, every, unit, starting }) as const;
  const by = (amount: number, month: string, everyMonths: number | null) =>
    ({ kind: "save-by-date", amount, month, everyMonths }) as const;
  const cover = (schedule: string, whenDue: boolean) =>
    ({ kind: "cover-schedule", scheduleId: schedule, whenDue }) as const;

  const refill = (
    amount: number,
    weeksFrom: string | null,
    keepExcess: boolean,
  ) => ({ kind: "refill-up-to", amount, weeksFrom, keepExcess }) as const;

  /** Each shape there is, and what it budgets in November, worked by hand. */
  const SHAPES: readonly [string, AutomationTerms, number][] = [
    ["days: the 1st, 11th and 21st", fixed(150, 10, "day", "2026-11-01"), 450],
    ["weeks: the 2nd, 16th, 30th", fixed(1999, 2, "week", "2026-11-02"), 5997],
    ["months", fixed(40050, 1, "month", "2026-10-15"), 40050],
    ["years", fixed(12000, 1, "year", "2025-11-15"), 12000],
    ["by a month, twelve left, yearly", by(120000, "2027-10", 12), 10000],
    ["by a month, twelve left, each 18", by(90000, "2027-10", 18), 7500],
    ["by a month, six left, once", by(60000, "2027-04", null), 10000],
    // 5100.00 on 2031-01-15: 51 months.
    ["a schedule, month by month", cover("Insurance", false), 10000],
    ["a schedule when due, not yet", cover("Insurance", true), 0],
    ["a schedule when due, that month", cover("Boiler", true), 60000],
    ["a refill by the month", refill(40050, null, true), 40050],
    [
      "a refill that may take out, with nothing left over",
      refill(40050, null, false),
      40050,
    ],
    ["a refill for five Mondays", refill(1999, "2026-11-02", true), 9995],
  ];
  it.each(SHAPES)("%s", async (_, asked, budgets) => {
    const [terms, wanted, read, ran] = await inActual(
      person,
      async (library) => {
        const name = asked.kind === "cover-schedule" ? asked.scheduleId : null;
        const found = (await api.getSchedules()).find((it) => it.name === name);
        const terms: AutomationTerms =
          asked.kind === "cover-schedule"
            ? { ...asked, scheduleId: found?.id ?? "" }
            : asked;
        const wanted = storedFrom(terms, 1, name);
        await store(library, "unknown", wanted);
        const read = await stored(library, "unknown");
        const ran = await library.send("budget/dry-run-category-template", {
          month: MONTH,
          categoryId: idOf("unknown"),
          templates: read as never,
        });
        await store(library, "unknown", UNKNOWN);
        return [terms, wanted, read, ran] as const;
      },
    );
    expect(read).toEqual(wanted);
    expect(automationsIn(read ?? [], null).map((it) => it.terms)).toEqual([
      terms,
    ]);
    expect(ran).toMatchObject({ budgeted: budgets, errors: [] });
  });
});

it("keeps the others byte for byte when one is created or deleted", async () => {
  const goalDef = () =>
    inActual(person, async () => {
      const { data } = (await api.aqlQuery(
        api
          .q("categories")
          .filter({ id: idOf("unknown") })
          .select(["goal_def", "template_settings"]),
      )) as { data: { goal_def: string; template_settings: unknown }[] };
      return data[0];
    });
  const before = await goalDef();
  expect(before?.goal_def).toBe(JSON.stringify(UNKNOWN));
  const current = UNKNOWN.map(automationId);
  const answer = await r.call<{ now: { automations: { id: string }[] } }>(
    "create_budget_automation",
    {
      category: "Unknown",
      automation: {
        kind: "fixed-amount",
        amount: "12.34",
        starting: "2026-11-01",
      },
      currentAutomations: current,
    },
  );
  const ids = answer.now.automations.map(({ id }) => id);
  expect(ids.slice(0, 2)).toEqual(current);
  expect(
    (await goalDef())?.goal_def.startsWith(
      before?.goal_def.slice(0, -1) ?? "?",
    ),
  ).toBe(true);
  await r.call("delete_budget_automation", {
    category: "Unknown",
    automation: ids[2],
    currentAutomations: ids,
  });
  expect(await goalDef()).toEqual(before);
});

it("has nothing more asked of a copy that automations were tried in", async () => {
  const sent = await r.messages();
  const runner = await toolRunner(person, "2026-12-22");
  try {
    const after = runner.budget.read(async (open) => {
      await open.rehearseAutomations({
        month: MONTH,
        categoryIds: [idOf("periodic")],
      });
      return open.budgetMonth(MONTH);
    });
    await expect(after).rejects.toMatchObject({ code: "invalid-request" });
  } finally {
    await runner.stop();
  }
  // Actual wrote in that copy, in Notes too. None of it left.
  expect(await r.messages()).toBe(sent);
});
