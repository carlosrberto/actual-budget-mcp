// merge_payees over a fake budget: whom a call names, by now too, and what the
// answer shows.

import { expect, it } from "vitest";
import type { Rule } from "../actual/index.js";
import { RULE, setup } from "../testing/change-tool.js";
import { mergePayees } from "./merge-payees.js";

const ASKED = { keep: "Café Olé", merge: "Corner Market", transactionCount: 2 };

it("asks for each payee once, by its id, and names them in the answer", async () => {
  const { call, mergedPayees } = setup(mergePayees);
  const answer = await call({ ...ASKED, merge: ["corner market", "p1"] });
  expect(mergedPayees).toEqual([
    { keepId: "p2", mergeIds: ["p1"], transactionCount: 2 },
  ]);
  expect(answer).toMatchObject({
    changed: true,
    kept: { id: "p2", name: "Café Olé" },
    merged: [{ id: "p1", name: "Corner Market", transactions: 2 }],
    disagreeing: [{ id: RULE.id, text: RULE.text, schedule: null }],
    disagreeingCount: 1,
  });
});

it("asks for no deleted payee but those that aren't there", async () => {
  const wanted: (readonly string[])[] = [];
  const deletedPayees = async (names: readonly string[]) => {
    wanted.push(names);
    return [{ id: "old", name: "Corner Mkt" }];
  };
  const { call } = setup(mergePayees, { deletedPayees });
  await call(ASKED);
  await call({ ...ASKED, merge: ["Corner Mkt", "Corner Market"] });
  expect(wanted).toEqual([[], ["Corner Mkt"]]);
});

it("finds those deleted since, but one that is there first", async () => {
  const deletedPayees = async () => [
    { id: "old", name: "CORNER MKT" },
    { id: "older", name: "Corner Market" },
  ];
  const { call, mergedPayees } = setup(mergePayees, { deletedPayees });
  await call({ ...ASKED, merge: ["Corner Mkt", "Corner Market"] });
  expect(mergedPayees[0]?.mergeIds).toEqual(["old", "p1"]);
});

it.each([
  [{ merge: "Corner Markt" }, "not-found", /Corner Market/],
  [{ keep: "Nobody" }, "not-found", /no payee/],
  [{ merge: [] }, "invalid-request", /1 to 50/],
  [{ merge: [""] }, "invalid-request", /1 to 50/],
  [{ merge: Array(51).fill("p1") }, "invalid-request", /1 to 50/],
])("refuses %j", async (args, code, why) => {
  const { refused, mergedPayees } = setup(mergePayees);
  const failure = await refused({ ...ASKED, ...args });
  expect(failure.code).toBe(code);
  expect(failure.message).toMatch(why);
  expect(mergedPayees).toEqual([]);
});

it("lists some of many rules, and says how many there are", async () => {
  const many: Rule[] = Array.from({ length: 30 }, (_, i) => ({
    ...RULE,
    id: `r${i}`,
  }));
  const use = {
    id: "p2",
    transactions: 2,
    splits: 0,
    favorite: false,
    learnsCategories: true,
    locations: 0,
  };
  const { call } = setup(mergePayees, {
    mergePayees: async () => ({
      changed: true,
      kept: use,
      merged: [{ ...use, id: "p1" }],
      rules: 30,
      schedules: 0,
      disagreeing: many,
    }),
  });
  const answer = await call(ASKED);
  expect(answer.disagreeing).toHaveLength(20);
  expect(answer.disagreeingCount).toBe(30);
});
