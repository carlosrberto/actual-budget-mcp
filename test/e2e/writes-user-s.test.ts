// Creating, changing and deleting categories of an envelope budget, through
// MCP against the real Actual: what changes and nothing else, what is refused,
// and that a repeat never does it twice. User S's envelope budget is this
// file's alone.

import * as api from "@actual-app/api";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ENV } from "../../src/config.js";
import { type HoldProxy, startHoldProxy } from "../harness/hold-proxy.js";
import { monthOf } from "./budgeted.js";
import {
  type CategoryAnswer,
  groupsOf,
  namesIn,
  now,
  type PlacedAnswer,
} from "./categories.js";
import { context, heldDuring } from "./helpers.js";
import { inActual } from "./in-actual.js";
import { leakedSecrets, loggedText, logLines } from "./mcp.js";
import { cutShort, type Writer, writer } from "./writes.js";

type Args = Record<string, unknown>;

const CREATE = "create_category";
const UPDATE = "update_category";
const DELETE = "delete_category";

const { userS, serverUrl } = context();
const idOf = (key: string) => userS.categoryIds[key] as string;

let proxy: HoldProxy;
let s: Writer;
beforeAll(async () => {
  proxy = await startHoldProxy(serverUrl);
  s = await writer(userS, { [ENV.serverUrl]: proxy.url });
});
afterAll(async () => {
  await s?.server.close();
  await proxy?.close();
});

const call = (tool: string, args: Args) => s.call<CategoryAnswer>(tool, args);

/** Refused, with Actual's server as it was. */
async function refused(tool: string, args: Args): Promise<string> {
  const before = await s.messages();
  const said = await s.refused(tool, args);
  expect(await s.messages()).toBe(before);
  return said;
}

/** The same call again: it answers that it is so, and sends nothing. */
async function repeated<Answer = CategoryAnswer>(
  tool: string,
  args: Args,
): Promise<Answer> {
  const before = await s.messages();
  const answer = await s.call<Answer>(tool, args);
  expect(await s.messages()).toBe(before);
  return answer;
}

const DAILY = ["Rent", "Gifts", "Fun", "Food", "🛵 Delivery"];

describe("creating", () => {
  it("puts it first, or where the call says, in one change", async () => {
    expect(await namesIn(s, "Daily")).toEqual(DAILY);
    const first = { name: "Books", group: "Home" };
    expect(await call(CREATE, first)).toMatchObject({
      created: true,
      category: {
        name: "Books",
        group: { name: "Home" },
        income: false,
        hidden: false,
        after: null,
        before: { name: "Garden" },
      },
    });
    const asked = Date.now();
    const placed = {
      name: "🪴 Plants",
      group: "Home",
      hidden: true,
      position: { after: "Garden" },
    };
    await call(CREATE, placed);
    expect(proxy.changesSince(asked)).toBe(1);
    await call(CREATE, { name: "Tools", group: "Home", position: "end" });
    expect(await namesIn(s, "Home")).toEqual([
      "Books",
      "Garden",
      "🪴 Plants",
      "Repairs",
      "Tools",
    ]);
    // Repeated, it is the one there is, wherever it is.
    for (const again of [first, placed]) {
      expect(await repeated(CREATE, again)).toMatchObject({ created: false });
    }
  });

  it("makes an income one in the income group, as Actual sees it", async () => {
    const { category } = await call(CREATE, {
      name: "Refunds",
      group: "Income",
    });
    expect(category).toMatchObject({ income: true });
    const seen = await inActual(userS, () => api.getCategories());
    expect(seen.find(({ id }) => id === category.id)).toMatchObject({
      name: "Refunds",
      is_income: true,
    });
  });

  it("says that a hidden group hides it", async () => {
    const { category } = await call(CREATE, { name: "Old", group: "Attic" });
    expect(category).toMatchObject({ hidden: true, hiddenByGroup: true });
  });

  it.each<[string, Args, RegExp]>([
    ["a hidden one's", { name: "GIFTS", group: "Daily" }, /it may be hidden/],
    ["one in another case", { name: "food", group: "Daily" }, /name already/],
  ])("refuses a name that is %s", async (_, args, why) => {
    expect(await refused(CREATE, args)).toMatch(why);
  });
});

describe("changing", () => {
  const move = (position: unknown): Args => ({
    category: "Fun",
    current: now("Fun", "Daily"),
    changes: { position },
  });

  it.each<[unknown, string[]]>([
    ["start", ["Fun", "Rent", "Gifts", "Food", "🛵 Delivery"]],
    ["end", ["Rent", "Gifts", "Food", "🛵 Delivery", "Fun"]],
    [{ before: "Gifts" }, ["Rent", "Fun", "Gifts", "Food", "🛵 Delivery"]],
    [{ after: "🛵 Delivery" }, ["Rent", "Gifts", "Food", "🛵 Delivery", "Fun"]],
    [{ after: "Gifts" }, DAILY],
  ])("moves it within its group to %j", async (position, order) => {
    expect(await call(UPDATE, move(position))).toMatchObject({ changed: true });
    expect(await namesIn(s, "Daily")).toEqual(order);
    expect(await repeated(UPDATE, move(position))).toMatchObject({
      changed: false,
    });
    // And Actual's own library, on another copy.
    const seen = await inActual(userS, () => api.getCategoryGroups());
    expect(
      seen
        .find(({ name }) => name === "Daily")
        ?.categories?.map(({ name }) => name),
    ).toEqual(order);
  });

  it("moves it to another group, with all that it has", async () => {
    const before = await monthOf(s, "2026-11");
    const args = {
      category: "Food",
      current: now("Food", "Daily"),
      changes: { group: "Home", position: { before: "Repairs" } },
    };
    const asked = Date.now();
    expect(await call(UPDATE, args)).toMatchObject({
      changed: true,
      previous: { id: idOf("food"), group: { name: "Daily" } },
      category: { id: idOf("food"), group: { name: "Home" } },
    });
    expect(proxy.changesSince(asked)).toBe(1);
    expect(await namesIn(s, "Home")).toEqual([
      "Books",
      "Garden",
      "🪴 Plants",
      "Food",
      "Repairs",
      "Tools",
    ]);
    expect(await namesIn(s, "Daily")).not.toContain("Food");
    const after = await monthOf(s, "2026-11");
    expect(after.budgeted).toEqual(before.budgeted);
    expect(after.totals).toEqual(before.totals);
    expect(await s.rows({ category: "Food" })).toHaveLength(3);
    expect(await repeated(UPDATE, args)).toMatchObject({ changed: false });
    // Without a place, it goes to the end.
    await call(UPDATE, {
      category: "Food",
      current: now("Food", "Home"),
      changes: { group: "Daily" },
    });
    expect((await namesIn(s, "Daily")).at(-1)).toBe("Food");
  });

  it("renames it, and finds it again by the old name in a repeat", async () => {
    const args = {
      category: "Garden",
      current: now("Garden", "Home"),
      changes: { name: "🌻 Garden", hidden: true },
    };
    expect(await call(UPDATE, args)).toMatchObject({
      changed: true,
      foundByNewName: false,
      previous: { name: "Garden", hidden: false },
      category: { name: "🌻 Garden", hidden: true, hiddenByGroup: false },
    });
    expect(await repeated(UPDATE, args)).toMatchObject({
      changed: false,
      foundByNewName: true,
      category: { id: idOf("garden") },
    });
  });

  it("hides one, which is then left out of the list, and shows it again", async () => {
    const listed = async () =>
      JSON.stringify(await s.call<object>("list_categories", {}));
    const set = (hidden: boolean) =>
      call(UPDATE, {
        category: "Rent",
        current: now("Rent", "Daily", !hidden),
        changes: { hidden },
      });
    await set(true);
    expect(await listed()).not.toContain('"Rent"');
    expect(await namesIn(s, "Daily")).toContain("Rent");
    await set(false);
    expect(await listed()).toContain('"Rent"');
  });

  it("says that one shown again in a hidden group is hidden still", async () => {
    const of = (hidden: boolean) =>
      call(UPDATE, {
        category: "Clubs",
        current: now("Clubs", "Attic", true),
        changes: { hidden },
      });
    await of(true);
    expect((await of(false)).category).toMatchObject({
      hidden: true,
      hiddenByGroup: true,
    });
  });

  it.each<[string, Args, RegExp]>([
    [
      "from spending to income",
      {
        category: "Fun",
        current: now("Fun", "Daily"),
        changes: { group: "Income" },
      },
      /never from one kind to the other/,
    ],
    [
      "from income to spending",
      {
        category: "Bonus",
        current: now("Bonus", "Income"),
        changes: { group: "Daily" },
      },
      /never from one kind to the other/,
    ],
    [
      "to a hidden one's name",
      {
        category: "Fun",
        current: now("Fun", "Daily"),
        changes: { name: "gifts" },
      },
      /name already/,
    ],
    [
      "that isn't what the call says",
      {
        category: "Fun",
        current: now("Fun", "Daily", true),
        changes: { name: "Play" },
      },
      /changed-since/,
    ],
    [
      "by a name that is only close",
      {
        category: "Delivery",
        current: now("Delivery", "Daily"),
        changes: { hidden: true },
      },
      /Close names in the budget: .*🛵 Delivery/,
    ],
  ])("refuses one %s", async (_, args, why) => {
    expect(await refused(UPDATE, args)).toMatch(why);
  });
});

describe("what a rename does to automations", () => {
  interface Listed {
    readonly categories: readonly {
      readonly category: { readonly name: string };
      readonly wouldBudget: unknown;
      readonly problem: string | null;
    }[];
  }
  const problemOf = async (name: string) => {
    const { categories } = await s.call<Listed>("list_budget_automations", {
      month: "2026-11",
    });
    const found = categories.find(({ category }) => category.name === name);
    if (found === undefined) throw new Error(`${name} has no automation`);
    return found.problem;
  };
  const rename = (from: string, to: string) => ({
    category: from,
    current: now(from, "Income"),
    changes: { name: to },
  });

  it("counts those that name income by the old name, not by id", async () => {
    await inActual(userS, async (library) => {
      await library.send("notes-save", {
        id: idOf("fun"),
        note: "#template 10% of Bonus",
      });
      const template = {
        type: "percentage",
        directive: "template",
        priority: 1,
        percent: 5,
        previous: false,
        category: idOf("bonus"),
      };
      await library.send("budget/set-category-automations", {
        categoriesWithTemplates: [
          { id: idOf("rent"), templates: [template] as never },
        ],
        source: "ui",
        month: "2026-11",
      });
    });
    expect(await problemOf("Fun")).toBeNull();
    expect(await problemOf("Rent")).toBeNull();
    // In another case it is the same name for them.
    expect(await call(UPDATE, rename("Bonus", "BONUS"))).toMatchObject({
      changed: true,
      automationsStopped: 0,
    });
    expect(await problemOf("Fun")).toBeNull();

    const args = rename("BONUS", "Prizes");
    expect(await call(UPDATE, args)).toMatchObject({
      changed: true,
      automationsStopped: 1,
    });
    expect(await problemOf("Fun")).toMatch(/can't work them out/);
    expect(await problemOf("Rent")).toBeNull();
    expect(await repeated(UPDATE, args)).toMatchObject({
      changed: false,
      automationsStopped: 1,
    });

    await call(UPDATE, rename("Prizes", "Bonus"));
    expect(await problemOf("Fun")).toBeNull();
  });
});

it("doesn't take a misspelled name for one renamed already", async () => {
  // Gifts is hidden, which "Fod" isn't said to be.
  const args = (name: string) => ({
    category: "Fod",
    current: now("Fod", "Daily"),
    changes: { name },
  });
  expect(await refused(UPDATE, args("Gifts"))).toMatch(/not-found.*Food/);
  // This one is what a repeat would be too: nothing is saved, and the answer
  // says how it was found.
  expect(await repeated(UPDATE, args("Fun"))).toMatchObject({
    changed: false,
    category: { name: "Fun" },
    foundByNewName: true,
  });
});

it("says that a place is next to a category of another group", async () => {
  expect(
    await refused(UPDATE, {
      category: "Fun",
      current: now("Fun", "Daily"),
      changes: { position: { before: "Repairs" } },
    }),
  ).toMatch(/invalid-request.*another category group/);
});

it("puts one between two that Actual stores in one place", async () => {
  // Both are made first in the group of the same state, neither knowing of the
  // other, as from two devices.
  const { held } = proxy.holdNextChange();
  const mine = call(CREATE, { name: "Tie A", group: "Home" });
  await heldDuring(held, mine);
  await inActual(userS, async (library) => {
    const groups = await api.getCategoryGroups();
    await library.send("category-create", {
      name: "Tie B",
      groupId: groups.find(({ name }) => name === "Home")?.id as string,
      isIncome: false,
      hidden: false,
    });
  });
  proxy.release();
  await mine;
  const places = await inActual(userS, async () => {
    const { data } = (await api.aqlQuery(
      api.q("categories").select(["name", "sort_order"]),
    )) as { data: { name: string; sort_order: number }[] };
    return data
      .filter(({ name }) => name.startsWith("Tie "))
      .map((item) => item.sort_order);
  });
  expect(places).toHaveLength(2);
  expect(places[0]).toBe(places[1]);

  const [first, second, ...others] = await namesIn(s, "Home");
  expect([first, second].sort()).toEqual(["Tie A", "Tie B"]);
  const last = others.at(-1) as string;
  await call(UPDATE, {
    category: last,
    current: now(last, "Home"),
    changes: { position: { after: first } },
  });
  expect(await namesIn(s, "Home")).toEqual([
    first,
    last,
    second,
    ...others.slice(0, -1),
  ]);
  for (const name of ["Tie A", "Tie B"]) {
    await s.call(DELETE, { category: name, current: now(name, "Home") });
  }
});

it("suggests close names in every tool that takes one", async () => {
  expect(
    await refused("get_category_trend", {
      category: "delivery",
      start: "2026-10",
      end: "2026-11",
    }),
  ).toMatch(/🛵 Delivery/);
  expect(await refused("search_transactions", { category: "Fod" })).toMatch(
    /Close names in the budget: .*Food/,
  );
  expect(await refused("search_transactions", { account: "Cheking" })).toMatch(
    /Close names in the budget: .*Checking/,
  );
});

describe("deleting", () => {
  interface DeleteAnswer {
    readonly deleted: boolean;
    readonly category: { readonly id: string };
    readonly transferredTo: { readonly name: string } | null;
    readonly moved: object | null;
    readonly automationsDeleted: number;
    readonly notes: string | null;
  }
  const remove = (args: Args) => s.call<DeleteAnswer>(DELETE, args);

  it("deletes an empty one alone, once", async () => {
    const args = { category: "Tools", current: now("Tools", "Home") };
    expect(await remove(args)).toMatchObject({
      deleted: true,
      transferredTo: null,
      moved: null,
    });
    expect(await namesIn(s, "Home")).not.toContain("Tools");
    expect(await repeated<DeleteAnswer>(DELETE, args)).toMatchObject({
      deleted: false,
    });
  });

  it("says what one has, and changes nothing, without `transferTo`", async () => {
    const said = await refused(DELETE, {
      category: "Food",
      current: now("Food", "Daily"),
    });
    expect(said).toMatch(/3 transactions/);
    expect(said).toMatch(/budgeted in 3 months/);
    expect(said).toMatch(/1 rule or schedule naming it/);
    expect(said).toMatch(/hide this one instead/);
    // One with budgeted amounts alone, in past months and later ones.
    expect(
      await refused(DELETE, {
        category: "Gifts",
        current: now("Gifts", "Daily", true),
      }),
    ).toMatch(/has an amount budgeted in 2 months/);
    // And one that a rule alone names.
    expect(
      await refused(DELETE, {
        category: idOf("garden"),
        current: now("🌻 Garden", "Home", true),
      }),
    ).toMatch(/has 1 rule or schedule naming it/);
  });

  it.each<[string, Args, RegExp]>([
    ["to income", { transferTo: "Salary" }, /one is income/],
    ["to itself", { transferTo: "Food" }, /very category/],
    ["to one there isn't", { transferTo: "Foods" }, /not-found.*Food/],
  ])("doesn't give what one has %s", async (_, args, why) => {
    expect(
      await refused(DELETE, {
        category: "Food",
        current: now("Food", "Daily"),
        ...args,
      }),
    ).toMatch(why);
  });

  it("gives all it has to a hidden one, in every month, once", async () => {
    const months = ["2026-09", "2026-10", "2026-11", "2026-12"];
    const budgeted = async () =>
      Promise.all(
        months.map(async (month) => (await monthOf(s, month)).budgeted),
      );
    const before = await budgeted();
    const totals = (await monthOf(s, "2026-11")).totals;
    const args = {
      category: "Food",
      current: now("Food", "Daily"),
      transferTo: "Gifts",
    };
    const asked = Date.now();
    expect(await remove(args)).toEqual({
      deleted: true,
      category: { id: idOf("food"), name: "Food" },
      transferredTo: { id: idOf("gifts"), name: "Gifts" },
      moved: { transactions: 3, budgetedMonths: 3, rules: 1 },
      automationsDeleted: 0,
      notes: null,
    });
    // One request has all of it: the amounts too, which Actual doesn't await.
    expect(proxy.changesSince(asked)).toBe(1);
    expect(await budgeted()).toEqual(
      before.map(({ Food, ...others }) => ({
        ...others,
        Gifts: (others.Gifts ?? 0) + (Food ?? 0),
      })),
    );
    expect((await monthOf(s, "2026-11")).totals).toMatchObject({
      budgetType: totals.budgetType,
    });
    const rows = await s.rows({ category: "Gifts" });
    expect(rows).toHaveLength(3);

    expect(await repeated<DeleteAnswer>(DELETE, args)).toMatchObject({
      deleted: false,
      category: { id: idOf("food") },
      moved: null,
    });
    // The rule that named it names the other one now.
    const rules = await inActual(userS, () => api.getRules());
    const set = rules.flatMap(({ actions }) =>
      actions.flatMap((action) => ("value" in action ? [action.value] : [])),
    );
    expect(set).toContain(idOf("gifts"));
    expect(set).not.toContain(idOf("food"));
  });

  it("asks about automations, and answers what the notes said", async () => {
    const NOTE = "Paint first\n#template 50";
    await inActual(userS, (library) =>
      library.send("notes-save", { id: idOf("repairs"), note: NOTE }),
    );
    const args = { category: "Repairs", current: now("Repairs", "Home") };
    expect(await refused(DELETE, args)).toMatch(/1 budget automation/);
    expect(await remove({ ...args, deleteAutomations: true })).toMatchObject({
      deleted: true,
      automationsDeleted: 1,
      notes: NOTE,
    });
  });

  it("doesn't delete income that another's automation takes a part of", async () => {
    // Fun has one, from above.
    const args = { category: "Bonus", current: now("Bonus", "Income") };
    expect(await refused(DELETE, args)).toMatch(/a percentage of this one/);
  });
});

it.each<[string, () => void, boolean]>([
  ["answer was lost", () => proxy.releaseLosingAnswer(), false],
  ["request never got there", () => proxy.refuse(), true],
])(
  "is unconfirmed when the %s, and a repeat makes it so once",
  async (what, end, madeByRepeat) => {
    const name = `Cut ${what}`;
    const create = { name, group: "Daily", position: "end" };
    expect(await cutShort(s, proxy, CREATE, create, end)).toContain(
      "write-unconfirmed",
    );
    const { created, category } = await call(CREATE, create);
    expect(created).toBe(madeByRepeat);
    const named = async () =>
      (await namesIn(s, "Daily")).filter((item) => item === name).length;
    expect(await named()).toBe(1);

    const rename = {
      category: name,
      current: now(name, "Daily"),
      changes: { name: `${name}!` },
    };
    expect(await cutShort(s, proxy, UPDATE, rename, end)).toContain(
      "write-unconfirmed",
    );
    expect((await call(UPDATE, rename)).changed).toBe(madeByRepeat);

    const remove = {
      category: `${name}!`,
      current: now(`${name}!`, "Daily"),
    };
    expect(await cutShort(s, proxy, DELETE, remove, end)).toContain(
      "write-unconfirmed",
    );
    const deleted = await s.call<{
      readonly deleted: boolean;
      readonly category: Pick<PlacedAnswer, "id">;
    }>(DELETE, remove);
    expect(deleted.deleted).toBe(madeByRepeat);
    expect(deleted.category.id).toBe(category.id);
  },
);

it("logs ids alone, and leaves no secret", async () => {
  const writes = logLines(s.server.stderr()).filter(
    ({ event }) => event === "write",
  );
  expect(writes.length).toBeGreaterThan(10);
  const log = loggedText(s.server.stderr());
  for (const group of await groupsOf(s)) {
    for (const { name } of group.categories) expect(log).not.toContain(name);
  }
  expect(log).not.toContain("Paint first");
  expect(leakedSecrets(s.server.stderr(), [userS.apiKey])).toEqual([]);
});
