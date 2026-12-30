import { describe, expect, it } from "vitest";
import { GROUPS } from "../testing/budget.js";
import type { StoredCategory } from "./automation-rules.js";
import { automationLines } from "./automation-terms.js";
import {
  checkCategoryRemoval,
  checkCategoryUpdate,
  checkNewCategory,
  nameTakenAway,
  percentagesNamed,
  percentagesOf,
  sameName,
} from "./category-rules.js";
import type {
  CategoryRemoval,
  CategoryUpdate,
  CategoryUse,
  NewCategory,
} from "./types.js";

// Daily: Food, Pets (hidden). Past (hidden): Clubs. Income: Salary.

describe("two names", () => {
  it.each([
    ["Café", "CAFÉ", true],
    ["Café", "Cafe\u0301", true],
    [" Food", "food ", true],
    ["Straße", "STRASSE", true],
    ["Café", "Cafe", false],
    ["🛵 Delivery", "Delivery", false],
  ])("%j and %j", (one, other, same) => {
    expect(sameName(one, other)).toBe(same);
  });
});

describe("a new category", () => {
  const asked = (change: Partial<NewCategory> = {}): NewCategory => ({
    name: "Books",
    groupId: "daily",
    hidden: false,
    position: null,
    ...change,
  });

  it("is added, to know its group's kind by, or found by its very name", () => {
    expect(checkNewCategory(asked({ groupId: "in" }), GROUPS)).toMatchObject({
      group: { income: true },
      doneId: null,
    });
    // Where it is by now doesn't matter: the answer says it.
    const again = asked({ name: "Food", position: "end" });
    expect(checkNewCategory(again, GROUPS).doneId).toBe("food");
    // The same name in another group is another category.
    const other = asked({ name: "Food", groupId: "past" });
    expect(checkNewCategory(other, GROUPS).doneId).toBeNull();
  });

  it.each<[string, Partial<NewCategory>, RegExp]>([
    ["a name in another case", { name: "FOOD" }, /with that name already/],
    ["a hidden one's name", { name: "Pets" }, /may be hidden/],
    ["no name", { name: "" }, /1 to 100/],
    ["spaces around it", { name: " Books" }, /spaces/],
    ["two lines", { name: "a\nb" }, /one line/],
    ["a group that isn't there", { groupId: "x" }, /No category group/],
    [
      "a place next to another group's",
      { position: { after: "clubs" } },
      /list/,
    ],
  ])("is refused with %s", (_, change, why) => {
    expect(() => checkNewCategory(asked(change), GROUPS)).toThrow(why);
  });
});

describe("a change of a category", () => {
  const FOOD = { name: "Food", groupId: "daily", hidden: false };
  const asked = (
    to: CategoryUpdate["to"],
    change: Partial<CategoryUpdate> = {},
  ): CategoryUpdate => ({ categoryId: "food", current: FOOD, to, ...change });

  it("writes only what differs, and moves only what isn't there", () => {
    expect(
      checkCategoryUpdate(asked({ name: "food", hidden: false }), GROUPS),
    ).toEqual({ fields: { name: "food" }, move: null });
    expect(checkCategoryUpdate(asked({ position: "end" }), GROUPS)).toEqual({
      fields: {},
      move: { groupId: "daily", position: "end" },
    });
    expect(checkCategoryUpdate(asked({ groupId: "past" }), GROUPS)).toEqual({
      fields: {},
      move: { groupId: "past", position: "end" },
    });
  });

  it("is done when all of it is so, whatever the call says it was", () => {
    const current = { name: "Meals", groupId: "past", hidden: true };
    const to = {
      name: "Food",
      groupId: "daily",
      hidden: false,
      position: { before: "pets" },
    };
    expect(checkCategoryUpdate(asked(to, { current }), GROUPS)).toBeNull();
  });

  it("knows a category in a hidden group as hidden, and shows it alone", () => {
    const clubs = {
      categoryId: "clubs",
      current: { name: "Clubs", groupId: "past", hidden: true },
    };
    // It isn't hidden itself: nothing to write.
    expect(checkCategoryUpdate(asked({ hidden: false }, clubs), GROUPS)).toBe(
      null,
    );
    expect(checkCategoryUpdate(asked({ hidden: true }, clubs), GROUPS)).toEqual(
      { fields: { hidden: true }, move: null },
    );
  });

  it.each([
    [{ ...FOOD, name: "food" }, /another name than/],
    [{ ...FOOD, groupId: "past", hidden: true }, /group, and another hidden/],
  ])("is changed-since when it is something else", (current, why) => {
    const change = () =>
      checkCategoryUpdate(asked({ name: "Meals" }, { current }), GROUPS);
    expect(change).toThrow(expect.objectContaining({ code: "changed-since" }));
    expect(change).toThrow(why);
  });

  it.each<[string, CategoryUpdate["to"], RegExp]>([
    ["to the income group", { groupId: "in" }, /never from one kind/],
    ["to another's name", { name: "pets" }, /with that name already/],
    ["of nothing", {}, /Say what to change/],
    ["to a place next to itself", { position: { after: "food" } }, /very one/],
    ["to a group that isn't there", { groupId: "x" }, /No category group/],
  ])("is refused %s", (_, to, why) => {
    expect(() => checkCategoryUpdate(asked(to), GROUPS)).toThrow(why);
  });

  it("is refused where the other group has the name it keeps", () => {
    const groups = GROUPS.map((group) =>
      group.id === "past"
        ? {
            ...group,
            categories: [
              { id: "x", name: "FOOD", income: false, hidden: false },
            ],
          }
        : group,
    );
    expect(() =>
      checkCategoryUpdate(asked({ groupId: "past" }), groups),
    ).toThrow(/with that name already/);
  });
});

describe("deleting a category", () => {
  const USE: CategoryUse = {
    transactions: 0,
    budgeted: new Map(),
    rules: 0,
    automations: 0,
    percentagesOfIt: 0,
    note: null,
  };
  const asked = (change: Partial<CategoryRemoval> = {}): CategoryRemoval => ({
    categoryId: "food",
    current: { name: "Food", groupId: "daily", hidden: false },
    transferToId: null,
    deleteAutomations: false,
    ...change,
  });
  const SALARY = asked({
    categoryId: "salary",
    current: { name: "Salary", groupId: "in", hidden: false },
  });
  const check = (removal: CategoryRemoval, use: Partial<CategoryUse>) => () =>
    checkCategoryRemoval(removal, GROUPS, { ...USE, ...use });

  it.each<[string, Partial<CategoryUse>, RegExp]>([
    ["transactions", { transactions: 1 }, /has 1 transaction\. Give/],
    [
      "budgeted amounts",
      { budgeted: new Map([["2026-11", 5]]) },
      /budgeted in 1 month\./,
    ],
    ["a rule", { rules: 2 }, /2 rules or schedules naming it/],
    [
      "all of them",
      { transactions: 7, budgeted: new Map([["2026-11", -5]]), rules: 1 },
      /7 transactions, an amount .* 1 month, 1 rule or schedule naming it/,
    ],
  ])("needs another to take its %s", (_, use, why) => {
    expect(check(asked(), use)).toThrow(why);
    expect(check(asked(), use)).toThrow(/hide this one instead/);
    expect(check(asked({ transferToId: "clubs" }), use)).not.toThrow();
  });

  it("takes one with nothing in it as it is", () => {
    expect(check(asked(), {})).not.toThrow();
  });

  it("needs a word about its automations, also when it goes to another", () => {
    const use = { automations: 2 };
    expect(check(asked({ transferToId: "clubs" }), use)).toThrow(
      /2 budget automations.*`deleteAutomations`/,
    );
    expect(check(asked({ deleteAutomations: true }), use)).not.toThrow();
  });

  it("doesn't lose what income has budgeted, nor who takes a part of it", () => {
    const budgeted = new Map([["2026-11", 5]]);
    const moved = { ...SALARY, transferToId: "salary2" };
    const groups = GROUPS.map((group) =>
      group.income
        ? {
            ...group,
            categories: [
              ...group.categories,
              { id: "salary2", name: "Bonus", income: true, hidden: false },
            ],
          }
        : group,
    );
    const income = (use: Partial<CategoryUse>) => () =>
      checkCategoryRemoval(moved, groups, { ...USE, ...use });
    expect(income({ transactions: 3 })).not.toThrow();
    expect(income({ budgeted })).toThrow(/would lose.*set them to 0 first/);
    expect(income({ percentagesOfIt: 1 })).toThrow(/a percentage of this one/);
  });

  it.each<[string, CategoryRemoval, RegExp]>([
    ["itself", asked({ transferToId: "food" }), /very category/],
    ["income", asked({ transferToId: "salary" }), /one is income/],
    ["a category from income", { ...SALARY, transferToId: "food" }, /income/],
    ["none there is", asked({ transferToId: "x" }), /`transferTo` is no/],
  ])("doesn't give what it has to %s", (_, removal, why) => {
    expect(check(removal, {})).toThrow(why);
  });

  it("is changed-since when it is something else by now", () => {
    const current = { name: "Food", groupId: "daily", hidden: true };
    expect(check(asked({ current }), {})).toThrow(
      expect.objectContaining({ code: "changed-since" }),
    );
  });
});

describe("automations that take a percentage of an income category", () => {
  const stored = (change: Partial<StoredCategory>): StoredCategory => ({
    categoryId: "food",
    income: false,
    managed: true,
    stored: [],
    note: "",
    ...change,
  });
  const percentage = (category: string) =>
    stored({ stored: [{ type: "percentage", percent: 10, category }] });
  const noted = (note: string) => stored({ managed: false, note });

  it("are counted by its id and its name, but for its own", () => {
    const count = (...categories: StoredCategory[]) =>
      percentagesOf({ id: "s1", name: "Salary" }, categories, automationLines);
    expect(count(percentage("s1"), percentage("SALARY"))).toBe(2);
    expect(count(percentage("all income"), percentage("Side job"))).toBe(0);
    expect(count(noted("#template 10% of Salary"))).toBe(1);
    expect(count(noted("#template-2 7.5% of previous salary "))).toBe(1);
    expect(count(noted("10% of Salary\n#template 10% of Salary extra"))).toBe(
      0,
    );
    expect(count({ ...percentage("s1"), categoryId: "s1" })).toBe(0);
  });

  it("are counted by its name alone, its own too", () => {
    const count = (name: string, ...categories: StoredCategory[]) =>
      percentagesNamed(name, categories, automationLines);
    const own = { ...percentage("salary"), categoryId: "s1" };
    expect(
      count("Salary", percentage("s1"), own, noted("#template 5% of SALARY")),
    ).toBe(2);
    // Actual takes these for all the income, whatever a category is named.
    expect(count("All income", percentage("all income"))).toBe(0);
  });
});

describe("the name a change takes away from income", () => {
  const SALARY = { name: "Salary", groupId: "in", hidden: false };
  const change = (
    to: CategoryUpdate["to"],
    more: Partial<CategoryUpdate> = {},
  ) =>
    nameTakenAway(
      { categoryId: "salary", current: SALARY, to, ...more },
      GROUPS,
    );

  it("is the old one, for a repeat too", () => {
    expect(change({ name: "Wages" })).toBe("Salary");
    const current = { ...SALARY, name: "Pay" };
    expect(change({ name: "Salary" }, { current })).toBe("Pay");
  });

  it("is none in another case, without a new name, or for spending", () => {
    expect(change({ name: "SALARY" })).toBeNull();
    expect(change({ hidden: true })).toBeNull();
    const food = {
      categoryId: "food",
      current: { name: "Food", groupId: "daily", hidden: false },
    };
    expect(change({ name: "Meals" }, food)).toBeNull();
  });

  it("is none while another income category has it", () => {
    const groups = GROUPS.map((group) =>
      group.income
        ? {
            ...group,
            categories: [
              ...group.categories,
              { id: "s2", name: "salary", income: true, hidden: false },
            ],
          }
        : group,
    );
    const asked = {
      categoryId: "salary",
      current: SALARY,
      to: { name: "Wages" },
    };
    expect(nameTakenAway(asked, groups)).toBeNull();
  });
});
