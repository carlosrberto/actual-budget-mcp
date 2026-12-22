// The answers of list_categories and list_payees.

import { describe, expect, it } from "vitest";
import { GROUPS, PAYEES } from "../testing/budget.js";
import { describeCategories } from "./list-categories.js";
import { describePayees } from "./list-payees.js";

describe("describeCategories", () => {
  it("leaves out hidden ones, and those of a hidden group, and counts them", () => {
    const answer = describeCategories(GROUPS, false);
    expect(
      answer.groups.map((g) => [g.name, g.categories.map((c) => c.name)]),
    ).toEqual([
      ["Daily", ["Food"]],
      ["Income", ["Salary"]],
    ]);
    expect(answer.leftOut).toMatchObject([
      { what: "hidden groups", count: 1 },
      { what: "hidden categories", count: 2 },
    ]);
  });

  it("marks a category hidden when its group is", () => {
    const answer = describeCategories(GROUPS, true);
    expect(answer.groups[1]?.categories[0]).toMatchObject({ hidden: true });
    expect(answer.leftOut).toEqual([]);
  });
});

describe("describePayees", () => {
  const asked = { includeTransfers: false, limit: 100, offset: 0 };

  it("leaves transfers out, and says so", () => {
    const answer = describePayees(PAYEES, asked);
    expect(answer.payees.map((p) => p.id)).toEqual(["p1", "p2"]);
    expect(answer).toMatchObject({ total: 2, leftOut: [{ count: 1 }] });
  });

  it("finds a part of a name, accents aside, and totals past the page", () => {
    expect(describePayees(PAYEES, { ...asked, search: "OLE" }).payees).toEqual([
      { id: "p2", name: "Café Olé" },
    ]);
    expect(
      describePayees(PAYEES, { ...asked, includeTransfers: true, limit: 1 }),
    ).toMatchObject({ total: 3, nextOffset: 1, leftOut: [] });
  });
});
