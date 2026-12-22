import { describe, expect, it } from "vitest";
import { pick } from "./named.js";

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
