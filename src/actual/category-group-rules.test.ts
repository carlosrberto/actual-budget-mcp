import { describe, expect, it } from "vitest";
import { GROUPS } from "../testing/budget.js";
import {
  checkGroupRemoval,
  checkGroupUpdate,
  checkNewGroup,
  groupOrder,
} from "./category-group-rules.js";
import type { CategoryGroupUpdate, NewCategoryGroup } from "./types.js";

// Daily: Food, Pets (hidden). Past (hidden): Clubs. Income: Salary.

const INCOME = GROUPS.find(({ income }) => income) ?? GROUPS[0];
const DAILY = { name: "Daily", hidden: false };

it("orders groups among those of their kind", () => {
  expect(groupOrder(GROUPS, false)).toEqual(["daily", "past"]);
  expect(groupOrder(GROUPS, true)).toEqual(["in"]);
});

describe("a new group", () => {
  const asked = (change: Partial<NewCategoryGroup>): NewCategoryGroup => ({
    name: "Trips",
    hidden: false,
    position: null,
    ...change,
  });

  it("is added, or found by its very name", () => {
    expect(checkNewGroup(asked({ position: "start" }), GROUPS)).toBeNull();
    expect(checkNewGroup(asked({ name: "Daily" }), GROUPS)).toBe("daily");
  });

  it.each<[string, Partial<NewCategoryGroup>, RegExp]>([
    ["a hidden one's name", { name: "past" }, /it may be hidden/],
    ["another state", { name: "Daily", hidden: true }, /name already/],
    ["the income one's", { name: INCOME?.name ?? "" }, /name already/],
    ["a place by income", { position: { after: "in" } }, /isn't in the list/],
    ["no name", { name: "" }, /1 to 100/],
  ])("is refused with %s", (_, change, why) => {
    expect(() => checkNewGroup(asked(change), GROUPS)).toThrow(why);
  });
});

describe("a change of a group", () => {
  const asked = (
    to: CategoryGroupUpdate["to"],
    change: Partial<CategoryGroupUpdate> = {},
  ): CategoryGroupUpdate => ({
    groupId: "daily",
    current: DAILY,
    to,
    ...change,
  });
  const income = {
    groupId: "in",
    current: { name: INCOME?.name ?? "", hidden: false },
  };

  it("writes only what differs", () => {
    expect(
      checkGroupUpdate(asked({ name: "daily", hidden: false }), GROUPS),
    ).toEqual({ fields: { name: "daily" }, position: null });
    expect(checkGroupUpdate(asked({ position: "end" }), GROUPS)).toEqual({
      fields: {},
      position: "end",
    });
    expect(
      checkGroupUpdate(asked({ name: "Earnings" }, income), GROUPS),
    ).toEqual({ fields: { name: "Earnings" }, position: null });
  });

  it("is done when all of it is so, whatever the call says it was", () => {
    const current = { name: "Usual", hidden: true };
    const to = { name: "Daily", hidden: false, position: "start" } as const;
    expect(checkGroupUpdate(asked(to, { current }), GROUPS)).toBeNull();
  });

  it("is changed-since when it is something else", () => {
    const current = { name: "Usual", hidden: true };
    const change = () =>
      checkGroupUpdate(asked({ name: "Meals" }, { current }), GROUPS);
    expect(change).toThrow(expect.objectContaining({ code: "changed-since" }));
    expect(change).toThrow(/another name, and another hidden/);
  });

  it.each<[string, CategoryGroupUpdate, RegExp]>([
    ["hiding income", asked({ hidden: true }, income), /can't be hidden/],
    ["another's name", asked({ name: "PAST" }), /name already/],
    ["nothing", asked({}), /Say what to change/],
    ["a place by income", asked({ position: { before: "in" } }), /the list/],
    ["none there is", asked({ hidden: true }, { groupId: "x" }), /No category/],
  ])("refuses %s", (_, change, why) => {
    expect(() => checkGroupUpdate(change, GROUPS)).toThrow(why);
  });
});

describe("deleting a group", () => {
  const empty = GROUPS.map((group) =>
    group.id === "daily" ? { ...group, categories: [] } : group,
  );
  const asked = { groupId: "daily", current: DAILY };

  it("takes one with nothing in it", () => {
    expect(() => checkGroupRemoval(asked, empty, 0)).not.toThrow();
  });

  it("refuses one with categories, hidden ones counted, or in a rule", () => {
    expect(() => checkGroupRemoval(asked, GROUPS, 0)).toThrow(
      /2 categories in it, of which 1 hidden/,
    );
    expect(() => checkGroupRemoval(asked, empty, 1)).toThrow(/1 rule has/);
  });

  it("refuses income's, and one that is something else by now", () => {
    const income = {
      groupId: "in",
      current: { name: INCOME?.name ?? "", hidden: false },
    };
    expect(() => checkGroupRemoval(income, GROUPS, 0)).toThrow(/income group/);
    const current = { ...DAILY, hidden: true };
    expect(() => checkGroupRemoval({ ...asked, current }, empty, 0)).toThrow(
      expect.objectContaining({ code: "changed-since" }),
    );
  });
});
