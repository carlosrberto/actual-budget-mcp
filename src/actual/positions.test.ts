import { describe, expect, it } from "vitest";
import { checkPosition, isAt, targetOf } from "./positions.js";
import type { Position } from "./types.js";

const ORDER = ["a", "b", "c", "d"];

/** What Actual does with a target: before it, or at the end. */
function moved(id: string, targetId: string | null): string[] {
  const others = ORDER.filter((item) => item !== id);
  const place = targetId === null ? -1 : others.indexOf(targetId);
  return place === -1
    ? [...others, id]
    : [...others.slice(0, place), id, ...others.slice(place)];
}

describe("where something goes", () => {
  it.each<[string, Position, string]>([
    ["c", "start", "cabd"],
    ["a", "end", "bcda"],
    ["d", { before: "b" }, "adbc"],
    ["a", { after: "b" }, "bacd"],
    // The next one is the item itself, which Actual's list has too.
    ["b", { after: "a" }, "abcd"],
    ["a", { after: "d" }, "bcda"],
    ["b", { before: "c" }, "abcd"],
    ["new", { after: "a" }, "anewbcd"],
    ["new", "start", "newabcd"],
  ])("puts %s at %j", (id, position, order) => {
    const after = moved(id, targetOf(ORDER, id, position));
    expect(after.join("")).toBe(order);
    expect(isAt(after, id, position)).toBe(true);
    if (order !== "abcd") expect(isAt(ORDER, id, position)).toBe(false);
  });

  it("is the end in an empty list, or in one with it alone", () => {
    expect(targetOf([], "a", "start")).toBeNull();
    expect(targetOf(["a"], "a", "start")).toBeNull();
    expect(isAt([], "a", "start")).toBe(false);
  });

  it("refuses to go next to itself, or to what isn't there", () => {
    expect(() => checkPosition(ORDER, "a", { after: "a" })).toThrow(/very one/);
    expect(() => checkPosition(ORDER, "a", { before: "x" })).toThrow(
      /isn't in/,
    );
    expect(() => checkPosition(ORDER, "a", { before: "b" })).not.toThrow();
    expect(() => checkPosition([], null, "end")).not.toThrow();
  });
});
