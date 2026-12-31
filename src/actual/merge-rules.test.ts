import { describe, expect, it } from "vitest";
import { PAYEES } from "../testing/budget.js";
import { RULE } from "../testing/change-tool.js";
import { checkMerge, newlyDisagreeing } from "./merge-rules.js";
import type { KnownRule } from "./rules.js";
import type { PayeeMerge, PayeeUse, Rule, RuleParts } from "./types.js";

const use = (id: string, transactions: number): PayeeUse => ({
  id,
  transactions,
  splits: 0,
  favorite: false,
  learnsCategories: true,
  locations: 0,
});
const DELETED = [
  { id: "gone", name: "Gone" },
  { id: "gone-too", name: "Gone Too" },
];

describe("a merge", () => {
  const check = (asked: Partial<PayeeMerge>, kept = 5, merged = 3) => {
    const all = { keepId: "p1", mergeIds: ["p2"], transactionCount: 3 };
    return checkMerge({ ...all, ...asked }, PAYEES, DELETED, {
      kept: use("p1", kept),
      merged: [use("p2", merged)],
    });
  };

  it("is made when as many would move as the call says", () => {
    expect(check({})).toBe(true);
    expect(() => check({}, 5, 4)).toThrow(/would move: 4, and.* says 3/);
  });

  it("is done when all are gone, and the one kept can have them", () => {
    const mergeIds = ["gone", "gone-too"];
    expect(check({ mergeIds }, 3)).toBe(false);
    expect(() => check({ mergeIds }, 2)).toThrow(/weren't merged into it/);
    expect(() => check({ mergeIds: ["gone", "p2"] })).toThrow(/1 is gone/);
  });

  it.each<[string, Partial<PayeeMerge>, RegExp]>([
    ["none", { mergeIds: [] }, /1 to 50/],
    ["one twice", { mergeIds: ["p2", "p2"] }, /once/],
    [
      "too many",
      { mergeIds: Array.from({ length: 51 }, (_, i) => `${i}`) },
      /1 to 50/,
    ],
    ["the one to keep", { mergeIds: ["p1"] }, /can't be one of those/],
    ["part of a transaction", { transactionCount: 0.5 }, /0 or more/],
    ["an unknown one", { mergeIds: ["none"] }, /No payee/],
    ["an unknown one to keep", { keepId: "none" }, /No payee/],
    ["a deleted one to keep", { keepId: "gone" }, /No payee/],
    ["an account's", { mergeIds: ["p3"] }, /stands for an account/],
    ["an account's to keep", { keepId: "p3" }, /stands for an account/],
  ])("is refused with %s", (_, asked, why) => {
    expect(() => check(asked)).toThrow(why);
  });
});

describe("the rules a merge leaves against each other", () => {
  const known = (id: string, payee: string, category: string): KnownRule => {
    const parts: RuleParts = {
      ...(RULE.parts as RuleParts),
      conditions: [{ field: "payee", op: "is", value: payee, direction: null }],
      actions: [{ does: "set-category", value: category }],
    };
    const rule: Rule = { ...RULE, id, parts };
    return { rule, stored: {} as KnownRule["stored"] };
  };
  const idsOf = (before: KnownRule[], now: KnownRule[]) =>
    newlyDisagreeing(before, now).map(({ id }) => id);
  const kept = known("a", "p1", "food");

  it("are those that set another thing for what is one payee now", () => {
    expect(
      idsOf(
        [kept, known("b", "p2", "clubs")],
        [kept, known("b", "p1", "clubs")],
      ),
    ).toEqual(["a", "b"]);
  });

  it("are found when one has a list, which the merge made one payee", () => {
    const listed = (value: readonly string[]): KnownRule => {
      const { rule, stored } = known("b", "", "clubs");
      const conditions = [
        { field: "payee", op: "oneOf", value, direction: null } as const,
      ];
      const parts = { ...(rule.parts as RuleParts), conditions };
      return { rule: { ...rule, parts }, stored };
    };
    // Actual gives the one kept in the place of each.
    expect(
      idsOf([kept, listed(["p1", "p2"])], [kept, listed(["p1", "p1"])]),
    ).toEqual(["a", "b"]);
  });

  it("aren't those that say the same, nor those that already were", () => {
    expect(
      idsOf([kept, known("b", "p2", "food")], [kept, known("b", "p1", "food")]),
    ).toEqual([]);
    const already = [kept, known("b", "p1", "clubs")];
    expect(idsOf(already, already)).toEqual([]);
  });
});
