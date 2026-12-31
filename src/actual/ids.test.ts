import { expect, it } from "vitest";
import { checkChangeable, checkFindable } from "./ids.js";

const UUID = "7c9e6679-7425-40de-944b-e07fc1f90ae7";

it("lets Actual change a transaction with any id but one with a quote", () => {
  expect(() => checkChangeable([UUID, "$7", ":7", "11/12 #1"])).not.toThrow();
  for (const id of ["x'", "x\0y"]) {
    expect(() => checkChangeable([UUID, id])).toThrow(/has a quote in it/);
  }
});

it("lets Actual look for a schedule or a category by a plain id alone", () => {
  expect(() => checkFindable("schedule", UUID)).not.toThrow();
  for (const id of ["$id", ":id", "x'", "two words", "x\0y", "a\n", ""]) {
    expect(() => checkFindable("schedule", id)).toThrow(/that schedule/);
    expect(() => checkFindable("category", id)).toThrow(/that category/);
  }
});
