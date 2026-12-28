import { describe, expect, it } from "vitest";
import * as z from "zod";
import { ACCOUNTS, GROUPS, PAYEES } from "../testing/budget.js";
import { row } from "../testing/rows.js";
import { type AskedFilters, filterInput, filtersOf } from "./filters.js";

const BUDGET = { accounts: ACCOUNTS, groups: GROUPS, payees: PAYEES };
const input = z.strictObject(filterInput);

const ROWS = {
  food: row({ categoryId: "food", payeeId: "p1" }),
  pets: row({ categoryId: "pets", payeeId: "p2", accountId: "card" }),
  clubs: row({ categoryId: "clubs", payeeId: "p2" }),
  bare: row({}),
};

const matching = (asked: AskedFilters) => {
  const { matches } = filtersOf(BUDGET, input.parse(asked));
  return Object.entries(ROWS)
    .filter(([, one]) => matches(one))
    .map(([name]) => name);
};

it.each<[string, AskedFilters, string[]]>([
  ["nothing asked", {}, ["food", "pets", "clubs", "bare"]],
  ["an empty exclude", { exclude: {} }, ["food", "pets", "clubs", "bare"]],
  ["one name, in any case", { category: "FOOD" }, ["food"]],
  ["any of several", { category: ["Food", "clubs"] }, ["food", "clubs"]],
  ["a group's categories", { categoryGroup: "Daily" }, ["food", "pets"]],
  [
    "categories and groups, together",
    { category: "Clubs", categoryGroup: "Daily" },
    ["food", "pets", "clubs"],
  ],
  [
    "every filter at once",
    { categoryGroup: "Daily", account: "Account card" },
    ["pets"],
  ],
  [
    "all but some; a row with none stays",
    { exclude: { category: "Food", payee: ["Café Olé"] } },
    ["bare"],
  ],
  [
    "a group but one of its categories",
    { categoryGroup: "Daily", exclude: { category: "Pets" } },
    ["food"],
  ],
  [
    "all but a group",
    { exclude: { categoryGroup: "Daily" } },
    ["clubs", "bare"],
  ],
  [
    "all but an account",
    { exclude: { account: "card" } },
    ["food", "clubs", "bare"],
  ],
])("matches %s", (_, asked, expected) => {
  expect(matching(asked)).toEqual(expected);
});

describe("what was applied", () => {
  it("is nothing without a filter", () => {
    expect(filtersOf(BUDGET, {}).applied).toBeUndefined();
    expect(filtersOf(BUDGET, { exclude: {} }).applied).toBeUndefined();
  });

  it("is each thing found, once, by id and name", () => {
    expect(
      filtersOf(BUDGET, {
        category: ["food", "Food"],
        exclude: { payee: "corner market" },
      }).applied,
    ).toEqual({
      category: [{ id: "food", name: "Food" }],
      exclude: { payee: [{ id: "p1", name: "Corner Market" }] },
    });
  });
});

describe("refuses", () => {
  it.each<[string, AskedFilters]>([
    ["one unknown name in a list", { category: ["Food", "Secret"] }],
    ["an unknown group", { categoryGroup: "Secret" }],
    ["an unknown name excluded", { exclude: { account: "Secret" } }],
  ])("%s", (_, asked) => {
    expect(() => filtersOf(BUDGET, asked)).toThrow(
      expect.objectContaining({
        code: "not-found",
        message: expect.not.stringContaining("Secret"),
      }),
    );
  });

  it("a name that several have", () => {
    const [payee] = PAYEES;
    if (payee === undefined) throw new Error("no payee");
    const payees = [payee, { ...payee, id: "twin" }];
    expect(() =>
      filtersOf({ ...BUDGET, payees }, { exclude: { payee: payee.name } }),
    ).toThrow(expect.objectContaining({ code: "ambiguous" }));
  });

  it.each<[string, AskedFilters]>([
    ["account", { account: "card", exclude: { account: ["card"] } }],
    ["payee", { payee: "p1", exclude: { payee: "p1" } }],
    ["group", { categoryGroup: "past", exclude: { categoryGroup: "past" } }],
    [
      "category, excluded by its group",
      { category: ["food", "clubs"], exclude: { categoryGroup: "past" } },
    ],
  ])("the same %s asked for and excluded", (_, asked) => {
    expect(() => filtersOf(BUDGET, asked)).toThrow(
      expect.objectContaining({ code: "invalid-request" }),
    );
  });

  it.each<[string, AskedFilters]>([
    [
      "a group with every category excluded",
      {
        categoryGroup: "Daily",
        exclude: { category: ["Food", "Pets"] },
      },
    ],
    ["a group with no category", { categoryGroup: "Empty" }],
    ["an empty list", { category: [] }],
    ["an empty list excluded", { exclude: { account: [] } }],
    ["an empty name", { payee: "" }],
    ["an empty name in a list", { payee: ["p1", ""] }],
    ["more than fifty", { payee: Array<string>(51).fill("p1") }],
  ])("%s", (_, asked) => {
    const [group] = GROUPS;
    if (group === undefined) throw new Error("no group");
    const empty = { ...group, id: "empty", name: "Empty", categories: [] };
    expect(() =>
      filtersOf({ ...BUDGET, groups: [...GROUPS, empty] }, input.parse(asked)),
    ).toThrow(expect.objectContaining({ code: "invalid-request" }));
  });

  it("an unknown key in `exclude`", () => {
    expect(input.safeParse({ exclude: { text: "a" } }).success).toBe(false);
  });
});
