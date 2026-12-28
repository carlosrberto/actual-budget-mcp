// A budget's name, and its id for the log: which text can be a name, which
// names are too alike, and an id that says neither.

import { describe, expect, it } from "vitest";
import {
  budgetId,
  budgetName,
  budgetsProblem,
  nameKey,
} from "./budget-names.js";

describe("a budget's name", () => {
  it.each(["Home", "Casa da Ünal", "R&D (2026)", "家計", "x".repeat(50)])(
    "can be %j",
    (name) => {
      expect(budgetName(name)).toBe(name);
    },
  );

  it.each(["", " ", " Home", "Home ", "a\nb", "a\u0000", "x".repeat(51)])(
    "can't be %j",
    (name) => {
      expect(budgetName(name)).toBeNull();
    },
  );

  it.each([7, null, undefined, ["Home"], {}])("can't be %j", (value) => {
    expect(budgetName(value)).toBeNull();
  });

  it("is kept in one form, however its accents were written", () => {
    expect(budgetName("Cafe\u0301")).toBe("Caf\u00e9");
  });

  it("is too like another that differs only in case, spaces or width", () => {
    expect(nameKey("OUR  Home")).toBe(nameKey("our home"));
    expect(nameKey("Ｈｏｍｅ")).toBe(nameKey("Home"));
    expect(nameKey("Café")).not.toBe(nameKey("Cafe"));
  });
});

describe("a budget's id for the log", () => {
  it("is the same for the same Sync ID, and doesn't have it", () => {
    const syncId = "00000000-0000-4000-8000-000000000001";
    expect(budgetId(syncId)).toMatch(/^b-[0-9a-f]{12}$/);
    expect(budgetId(syncId)).toBe(budgetId(syncId.toUpperCase()));
    expect(budgetId(syncId)).not.toBe(budgetId(syncId.replace("1", "2")));
  });
});

describe("a list of budgets", () => {
  const home = { id: "b-1", name: "Home" };
  const shop = { id: "b-2", name: "Shop" };

  it.each([
    ["one, named or not", [{ id: "b-1", name: null }], null],
    ["two", [home, shop], null],
    ["none", [], "none"],
    ["one twice", [home, { ...shop, id: "b-1" }], "same-budget"],
    ["two of one name", [home, { ...shop, name: "HOME" }], "same-name"],
    ["one without a name", [home, { ...shop, name: null }], "no-name"],
  ] as const)("with %s", (_, budgets, problem) => {
    expect(budgetsProblem(budgets)).toBe(problem);
  });
});
