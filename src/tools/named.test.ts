import { describe, expect, it } from "vitest";
import { pick, sharesName } from "./named.js";

const ITEMS = [
  { id: "1", name: "Food" },
  { id: "2", name: "Fun" },
  { id: "3", name: "fun " },
  // A name that is another item's id: the id wins.
  { id: "4", name: "1" },
];

describe("pick", () => {
  it("finds by id first, then by name in any case", () => {
    expect(pick(ITEMS, "1", "category").id).toBe("1");
    expect(pick(ITEMS, " FOOD", "category").id).toBe("1");
  });

  it.each([
    ["Private Thing", "not-found"],
    ["fun", "ambiguous"],
  ])("refuses %s as %s, without repeating it", (wanted, code) => {
    let thrown: unknown;
    try {
      pick(ITEMS, wanted, "category");
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toMatchObject({ code });
    expect((thrown as Error).message).not.toContain(wanted);
  });
});

it("says the names close to one that matches nothing, and takes none", () => {
  const items = [
    { id: "1", name: "🛵 Delivery" },
    { id: "2", name: "Rent" },
  ];
  expect(() => pick(items, "Delivery", "category")).toThrow(
    /no category.*Close names in the budget: "🛵 Delivery"\. Ask the person/,
  );
});

it("sharesName compares names as pick does", () => {
  const shares = sharesName([
    { id: "1", name: "Market" },
    { id: "2", name: " market" },
    { id: "3", name: "Bakery" },
  ]);
  expect(shares({ id: "1", name: "Market" })).toBe(true);
  expect(shares({ id: "3", name: "Bakery" })).toBe(false);
  expect(shares(null)).toBe(false);
});
