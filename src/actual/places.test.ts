// How a refusal names the items of a list: grouped by why, ten places of
// each at most, and within the room it has.

import { describe, expect, it } from "vitest";
import { byReason, MAX_PLACES } from "./places.js";

const at = (why: string, ...indexes: number[]) =>
  indexes.map((index) => ({ index, why }));

describe("a refusal's places", () => {
  it("are grouped by why, in the order each why first comes", () => {
    expect(
      byReason(
        "transactions",
        [...at("B.", 1), ...at("A.", 0, 2), ...at("B.", 3)].sort(
          (one, other) => one.index - other.index,
        ),
        500,
      ),
    ).toBe("transactions[0, 2]: A. transactions[1, 3]: B.");
  });

  it("name ten of each, and count the rest", () => {
    const many = at("Why.", ...Array.from({ length: 25 }, (_, n) => n));
    expect(byReason("lines", many, 500)).toBe(
      `lines[${[...Array(MAX_PLACES).keys()].join(", ")}] and 15 more: Why.`,
    );
  });

  it("count what doesn't fit, without cutting a sentence", () => {
    const whys = Array.from({ length: 50 }, (_, n) =>
      at(`Reason number ${n} of many, said at some length.`, n),
    ).flat();
    const said = byReason("transactions", whys, 300);
    expect(said.length).toBeLessThanOrEqual(300);
    expect(said).toMatch(/^transactions\[0\]: Reason number 0 /);
    expect(said).toMatch(/And \d+ more, for other reasons\.$/);
    const named = said.match(/transactions\[/g)?.length ?? 0;
    expect(said).toContain(`And ${50 - named} more`);
  });

  it("stay within the room, whatever the reasons", () => {
    const long = at("x".repeat(400), 0);
    expect(byReason("lines", long, 300)).toBe("And 1 more, for other reasons.");
  });
});
