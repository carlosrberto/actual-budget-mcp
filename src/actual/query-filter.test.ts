// What a filter becomes. That Actual then finds what was asked for, and only
// that, is test/e2e/payees-contract.test.ts's to prove.

import { expect, it } from "vitest";
import { checkNames, safeFilter } from "./query-filter.js";

const UNSAFE = /isn't safe/;

it("leaves what is plain as it is", () => {
  const plain = {
    id: "7c9e6679-7425-40de-944b-e07fc1f90ae7",
    parent_id: null,
    is_parent: true,
    schedule: { $ne: null },
    $and: [{ date: { $gte: "2026-01-01" } }, { account: "checking" }],
  };
  expect(safeFilter(plain)).toEqual(plain);
});

it.each([
  ["x' OR '1'='1", ["x'' OR ''1''=''1"]],
  ["$id", ["$id"]],
  [":id", [":id"]],
  ["a\\$b", ["a\\$b"]],
  ["two words", ["two words"]],
  // It would end the SQL there: nothing has it.
  ["x\0y", []],
])("asks for %j as a list of one", (text, list) => {
  const safe = { $oneof: list };
  expect(safeFilter({ id: text })).toEqual({ id: safe });
  expect(safeFilter({ $or: [{ payee: text }, { id: "a" }] })).toEqual({
    $or: [{ payee: safe }, { id: "a" }],
  });
  expect(safeFilter({ $and: { category: text } })).toEqual({
    $and: { category: safe },
  });
  expect(safeFilter({ name: { $transform: "$lower", $eq: text } })).toEqual({
    name: { $transform: "$lower", ...safe },
  });
  expect(safeFilter({ id: { $oneof: [text] } })).toEqual({ id: safe });
});

it("refuses another comparison of a text that isn't plain", () => {
  for (const op of ["$ne", "$gte", "$like"]) {
    expect(() => safeFilter({ id: { [op]: "x'" } })).toThrow(UNSAFE);
    expect(() => safeFilter({ id: [{ [op]: "x'" }] })).toThrow(UNSAFE);
  }
});

it.each<[string, Record<string, unknown>]>([
  ["a text in an object", { id: { $eq: { $lower: "x'" } } }],
  ["a list for another operator", { id: { $ne: ["x'"] } }],
  ["$oneof with a text", { id: { $oneof: "x'" } }],
  ["$oneof with an object", { id: { $oneof: { $eq: "x'" } } }],
  ["$oneof with an object in its list", { id: { $oneof: [{ a: "x'" }] } }],
  ["a text where conditions go", { $or: ["x'"] }],
  ["a list of texts for a field", { id: ["x'"] }],
  ["another field's name", { "id = 'x' OR id": "a" }],
  ["another function's name", { id: { $transform: "x'", $eq: "a" } }],
])("refuses %s", (_, filter) => {
  expect(() => safeFilter(filter)).toThrow(UNSAFE);
});

it("takes only names where a query has no text", () => {
  const names = [
    "*",
    ["id", { schedule_name: "schedule.name" }],
    { $sum: "$amount" },
    { date: "desc" },
    [],
  ];
  expect(() => checkNames(names)).not.toThrow();
  for (const text of ["x'", "a, b", "", "x\0y"]) {
    expect(() => checkNames([text])).toThrow(UNSAFE);
    expect(() => checkNames({ [text]: "id" })).toThrow(UNSAFE);
    expect(() => checkNames({ name: { $lower: text } })).toThrow(UNSAFE);
  }
});
