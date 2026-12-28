// What is taken from the rules, over plain data: one case for each thing a
// rule can do. That Actual's rules do them is tested end to end
// (test/e2e/writes-user-j.test.ts).

import { describe, expect, it } from "vitest";
import { ACCOUNTS, GROUPS, PAYEES } from "../testing/budget.js";
import { row } from "../testing/rows.js";
import { type NewRow, rowsOfTransaction } from "./new-rows.js";
import { fillFromRules, type RuledRow, reportOfRepeat } from "./rule-fill.js";
import type { NewTransaction, RulesReport } from "./types.js";
import type { BudgetParts } from "./write-rules.js";

const BUDGET: BudgetParts = {
  accounts: ACCOUNTS,
  categoryIds: new Set(
    GROUPS.flatMap((group) => group.categories.map(({ id }) => id)),
  ),
  payees: PAYEES,
};
const ASKED: NewTransaction = {
  id: "7c9e6679-7425-40de-944b-e07fc1f90ae7",
  accountId: "checking",
  date: "2026-12-01",
  amount: -1250,
  payee: { id: "p1" },
  categoryId: null,
  notes: null,
  cleared: false,
  fillFromRules: true,
};
const rowOf = (asked: NewTransaction) =>
  rowsOfTransaction(asked, "p1")[0] as NewRow;

function fill(ruled: RuledRow, change: Partial<NewTransaction> = {}) {
  const asked = { ...ASKED, ...change };
  const given = rowOf(asked);
  const outcome = { ruled: { notes: null, ...given, ...ruled } };
  return { asked, ...fillFromRules(asked, given, outcome, BUDGET) };
}
const report = (change: Partial<RulesReport> = {}): RulesReport => ({
  filled: [],
  leftOut: [],
  notUsed: null,
  ...change,
});

describe("fillFromRules", () => {
  it("fills in a category and notes left out", () => {
    const { asked, ...filling } = fill({ category: "food", notes: "#home" });
    expect(filling).toEqual({
      transaction: { ...asked, categoryId: "food", notes: "#home" },
      report: report({ filled: ["category", "notes"] }),
    });
  });

  it("keeps what was given, and names what the rules wanted", () => {
    const given = { categoryId: "clubs", notes: "bread" };
    const ruled = { category: "food", notes: "bread #home" };
    const { asked, ...filling } = fill(ruled, given);
    expect(filling).toEqual({
      transaction: asked,
      report: report({ leftOut: ["category", "notes"] }),
    });
    // To empty it is to change it too.
    expect(fill({ category: null }, given).report.leftOut).toEqual([
      "category",
    ]);
  });

  it("says nothing when the rules change nothing, or an empty field to empty", () => {
    expect(fill({}).report).toEqual(report());
    expect(fill({ notes: "", category: undefined }).report).toEqual(report());
  });

  it.each([
    ["account", "card"],
    ["date", "2020-01-01"],
    ["amount", -1],
    ["payee", "p2"],
    ["payee", null],
    ["cleared", true],
  ])("never changes the %s, and still fills in the rest", (field, value) => {
    const { asked, ...filling } = fill({ [field]: value, category: "food" });
    expect(filling).toEqual({
      transaction: { ...asked, categoryId: "food" },
      report: report({ filled: ["category"], leftOut: [field] as never }),
    });
  });

  it("doesn't give a payee to one without, either", () => {
    const asked = { ...ASKED, payee: null };
    const given = rowsOfTransaction(asked, null)[0] as NewRow;
    const outcome = { ruled: { ...given, payee: "p1" } };
    expect(fillFromRules(asked, given, outcome, BUDGET)).toEqual({
      transaction: asked,
      report: report({ leftOut: ["payee"] }),
    });
  });

  it.each<[string, RuledRow, RulesReport["notUsed"]]>([
    ["split it", { subtransactions: [{}, {}], payee: null }, "split"],
    ["delete it", { tombstone: 1 }, "delete"],
    ["make it a transfer", { payee: "p3" }, "transfer"],
  ])("takes nothing from rules that %s, and says so", (_, ruled, notUsed) => {
    const { asked, ...filling } = fill({ category: "food", ...ruled });
    expect(filling).toEqual({
      transaction: asked,
      report: report({ notUsed }),
    });
  });

  it.each(["failed", "may-make-payee"] as const)(
    "takes nothing when they weren't run: %s",
    (notRun) => {
      expect(fillFromRules(ASKED, rowOf(ASKED), { notRun }, BUDGET)).toEqual({
        transaction: ASKED,
        report: report({ notUsed: notRun }),
      });
    },
  );

  it.each<[string, RuledRow, Partial<NewTransaction>]>([
    ["a category there isn't", { category: "gone" }, {}],
    ["a category off budget", { category: "food" }, { accountId: "pension" }],
    [
      "a category for the whole of a split",
      { category: "food" },
      {
        parts: [
          { id: "a", amount: -1000, categoryId: "food", notes: null },
          { id: "b", amount: -250, categoryId: "pets", notes: null },
        ],
      },
    ],
    ["notes that are too long", { notes: "x".repeat(501) }, {}],
    ["notes that aren't text", { notes: 5 }, {}],
  ])("leaves out %s, and fills in the other", (_, bad, change) => {
    const [field] = Object.keys(bad);
    const other = field === "notes" ? { category: "food" } : { notes: "ok" };
    const { report: said } = fill({ ...other, ...bad }, change);
    expect(said).toEqual(
      report({ filled: Object.keys(other), leftOut: [field] } as never),
    );
  });
});

describe("reportOfRepeat", () => {
  it("has as filled only what is stored as the rules give it", () => {
    const filling = fill({ category: "food", notes: "#home" });
    const said = (change: object) =>
      reportOfRepeat(filling, row(change)).filled;
    expect(said({ categoryId: "food", notes: "#home" })).toEqual([
      "category",
      "notes",
    ]);
    expect(said({ categoryId: "pets", notes: "#home" })).toEqual(["notes"]);
    expect(said({ categoryId: null, notes: null })).toEqual([]);
  });
});
