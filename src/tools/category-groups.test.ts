// The tools that create, change and delete a category group, over a fake
// budget: what the names in a call become, and what each answers.

import { describe, expect, it } from "vitest";
import { MADE_ID, setup } from "../testing/change-tool.js";
import { createCategoryGroup } from "./create-category-group.js";
import { deleteCategoryGroup } from "./delete-category-group.js";
import { updateCategoryGroup } from "./update-category-group.js";

const DAILY = { name: "Daily", hidden: false };

describe("create_category_group", () => {
  it("asks for it in its place, and says where it stands", async () => {
    const { call, newGroups, logged } = setup(createCategoryGroup);
    const answer = await call({ name: " Trips ", position: { after: "past" } });
    expect(newGroups).toEqual([
      { name: "Trips", hidden: false, position: { after: "past" } },
    ]);
    expect(answer).toEqual({
      created: true,
      group: {
        id: MADE_ID,
        name: "Trips",
        income: false,
        hidden: false,
        categories: 0,
        after: { id: "past", name: "Past" },
        before: null,
      },
    });
    expect(logged).toMatchObject([{ event: "write", ids: [MADE_ID] }]);
    expect(JSON.stringify(logged)).not.toContain("Trips");
  });
});

describe("update_category_group", () => {
  it("asks for what the call says, by id", async () => {
    const { call, regrouped } = setup(updateCategoryGroup);
    const answer = await call({
      group: "daily",
      current: DAILY,
      changes: { name: "Usual", hidden: true, position: { after: "Past" } },
    });
    expect(regrouped).toEqual([
      {
        groupId: "daily",
        current: DAILY,
        to: { name: "Usual", hidden: true, position: { after: "past" } },
      },
    ]);
    expect(answer).toMatchObject({
      changed: true,
      previous: { name: "Daily", hidden: false, categories: 2 },
      group: { name: "Usual", hidden: true },
      foundByNewName: false,
    });
  });

  it("finds it by its new name when a rename is repeated", async () => {
    const { call, regrouped } = setup(updateCategoryGroup);
    const current = { ...DAILY, name: "Usual" };
    expect(
      await call({ group: "Usual", current, changes: { name: "Daily" } }),
    ).toMatchObject({ foundByNewName: true });
    expect(regrouped).toMatchObject([{ groupId: "daily" }]);
  });
});

it("doesn't take a misspelled group for one renamed already", async () => {
  const { refused, regrouped } = setup(updateCategoryGroup);
  // Past is hidden, which "Dail" isn't said to be.
  const asked = {
    group: "Dail",
    current: { name: "Dail", hidden: false },
    changes: { name: "Past" },
  };
  const { code, message } = await refused(asked);
  expect(code).toBe("not-found");
  expect(message).toMatch(/"Daily"/);
  expect(regrouped).toEqual([]);
});

describe("delete_category_group", () => {
  it("asks for it by id, and finds a deleted one when repeated", async () => {
    const { call, removedGroups } = setup(deleteCategoryGroup, {
      deletedCategoryGroups: async () => [{ id: "gone", name: "Trips" }],
    });
    expect(await call({ group: "Past", current: DAILY })).toEqual({
      deleted: true,
      group: { id: "past", name: "Past" },
    });
    await call({ group: "trips", current: { ...DAILY, name: "Trips" } });
    expect(removedGroups.map(({ groupId }) => groupId)).toEqual([
      "past",
      "gone",
    ]);
  });

  it("says the groups close to one that never was", async () => {
    const { refused } = setup(deleteCategoryGroup);
    const { code, message } = await refused({ group: "Dail", current: DAILY });
    expect(code).toBe("not-found");
    expect(message).toMatch(/"Daily"/);
  });
});
