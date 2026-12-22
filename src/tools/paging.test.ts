import { expect, it } from "vitest";
import { pageOf } from "./paging.js";

const ITEMS = ["a", "b", "c", "d"];

it.each([
  [2, 0, ["a", "b"], 2],
  // The last page exactly full: nothing after it.
  [2, 2, ["c", "d"], null],
  [3, 3, ["d"], null],
  [2, 9, [], null],
])("limit %i, offset %i", (limit, offset, items, nextOffset) => {
  expect(pageOf(ITEMS, { limit, offset })).toEqual({ items, nextOffset });
});
