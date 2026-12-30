// The tools that create, change and delete a category, over a fake budget:
// what the names in a call become, what a repeat finds, and what each answers.

import { describe, expect, it } from "vitest";
import { GROUPS } from "../testing/budget.js";
import { MADE_ID, setup } from "../testing/change-tool.js";
import { createCategory } from "./create-category.js";
import { deleteCategory } from "./delete-category.js";
import { updateCategory } from "./update-category.js";

const FOOD = { name: "Food", group: "Daily", hidden: false };

describe("create_category", () => {
  it("asks for it in its group, and says where it stands", async () => {
    const { call, newCategories, logged } = setup(createCategory);
    const answer = await call({
      name: " 📚 Books ",
      group: "daily",
      position: { after: "food" },
    });
    expect(newCategories).toEqual([
      {
        name: "📚 Books",
        groupId: "daily",
        hidden: false,
        position: { after: "food" },
      },
    ]);
    expect(answer).toEqual({
      created: true,
      category: {
        id: MADE_ID,
        name: "📚 Books",
        group: { id: "daily", name: "Daily" },
        income: false,
        hidden: false,
        hiddenByGroup: false,
        after: null,
        before: { id: "food", name: "Food" },
      },
    });
    expect(logged).toMatchObject([{ event: "write", ids: [MADE_ID] }]);
    expect(JSON.stringify(logged)).not.toContain("Books");
  });

  it("leaves the place to Actual, and says that a group is hidden", async () => {
    const { call, newCategories } = setup(createCategory);
    const answer = await call({ name: "Books", group: "Past" });
    expect(newCategories).toMatchObject([{ position: null }]);
    expect(answer.category).toMatchObject({
      hidden: true,
      hiddenByGroup: true,
    });
  });

  it("finds what `position` names in that group alone", async () => {
    const { refused, newCategories } = setup(createCategory);
    const asked = { name: "Books", group: "Daily" };
    const elsewhere = await refused({
      ...asked,
      position: { before: "Clubs" },
    });
    expect(elsewhere.code).toBe("invalid-request");
    expect(elsewhere.message).toMatch(/is in another category group/);
    const nowhere = await refused({ ...asked, position: { before: "Fod" } });
    expect(nowhere.code).toBe("not-found");
    expect(nowhere.message).toMatch(/"Food"/);
    expect(newCategories).toEqual([]);
  });

  it("says the groups close to one that isn't there", async () => {
    const { refused } = setup(createCategory);
    expect((await refused({ name: "Books", group: "Dayly" })).message).toMatch(
      /no category group.*"Daily"/,
    );
  });
});

describe("update_category", () => {
  it("asks for what the call says, by id, and answers before and after", async () => {
    const { call, recategorized } = setup(updateCategory);
    const answer = await call({
      category: "Food",
      current: FOOD,
      changes: { name: "Meals", hidden: true, position: { after: "Pets" } },
    });
    expect(recategorized).toEqual([
      {
        categoryId: "food",
        current: { name: "Food", groupId: "daily", hidden: false },
        to: { name: "Meals", hidden: true, position: { after: "pets" } },
      },
    ]);
    expect(answer).toMatchObject({
      changed: true,
      previous: { name: "Food", hidden: false },
      category: { name: "Meals", hidden: true, hiddenByGroup: false },
      foundByNewName: false,
    });
  });

  it("finds it by its new name when a rename is repeated", async () => {
    const { call, recategorized } = setup(updateCategory);
    const current = { ...FOOD, name: "Meals" };
    const again = { category: "meals", current, changes: { name: "Food" } };
    expect(await call(again)).toMatchObject({ foundByNewName: true });
    await call({
      category: "Meals",
      current,
      changes: { name: "Clubs", group: "Past" },
    });
    expect(recategorized.map(({ categoryId }) => categoryId)).toEqual([
      "food",
      "clubs",
    ]);
  });

  it("doesn't take another group's for the renamed one", async () => {
    const { refused } = setup(updateCategory);
    const current = { ...FOOD, name: "Meals" };
    const asked = { category: "Meals", current, changes: { name: "Clubs" } };
    expect((await refused(asked)).code).toBe("not-found");
  });

  it("doesn't take a call for a repeat of a rename that it can't be", async () => {
    const { refused } = setup(updateCategory);
    // It calls it by another name than the old one, or gives no new one.
    for (const [name, to] of [
      ["Meals", "Food"],
      ["Food", "Food"],
    ]) {
      const asked = {
        category: "Fod",
        current: { ...FOOD, name },
        changes: { name: to },
      };
      expect((await refused(asked)).code).toBe("not-found");
    }
  });

  it("doesn't take one that is hidden, or not, as the call wouldn't leave it", async () => {
    const { refused, call, recategorized } = setup(updateCategory);
    // Pets is hidden, and "Fod" isn't said to be: it was never renamed so.
    const current = { ...FOOD, name: "Fod" };
    const asked = { category: "Fod", current, changes: { name: "Pets" } };
    const { code, message } = await refused(asked);
    expect(code).toBe("not-found");
    expect(message).toMatch(/"Food"/);
    // Said to be hidden, or hidden by the same call, it may have been.
    await call({ ...asked, current: { ...current, hidden: true } });
    await call({ ...asked, changes: { name: "Pets", hidden: true } });
    expect(recategorized.map(({ categoryId }) => categoryId)).toEqual([
      "pets",
      "pets",
    ]);
  });

  it("needs what the category is now", () => {
    const { accepts } = setup(updateCategory);
    expect(accepts({ category: "Food", changes: { hidden: true } })).toBe(
      false,
    );
  });
});

describe("delete_category", () => {
  it("says what went to the other", async () => {
    const { call, removedCategories, logged } = setup(deleteCategory);
    const answer = await call({
      category: "Food",
      current: FOOD,
      transferTo: "clubs",
    });
    expect(removedCategories).toEqual([
      {
        categoryId: "food",
        current: { name: "Food", groupId: "daily", hidden: false },
        transferToId: "clubs",
        deleteAutomations: false,
      },
    ]);
    expect(answer).toEqual({
      deleted: true,
      category: { id: "food", name: "Food" },
      transferredTo: { id: "clubs", name: "Clubs" },
      moved: { transactions: 3, budgetedMonths: 2, rules: 1 },
      automationsDeleted: 0,
      notes: null,
    });
    expect(logged).toHaveLength(1);
  });

  it("finds it among the deleted when repeated, in the group it was in", async () => {
    const deleted = [
      { id: "other", name: "Fun", groupId: "past" },
      { id: "fun", name: "Fun", groupId: "daily" },
    ];
    const asked: unknown[] = [];
    const { call } = setup(deleteCategory, {
      categoryGroups: async () => GROUPS,
      deletedCategories: async () => deleted,
      deleteCategory: async ({ categoryId }) => {
        asked.push(categoryId);
        return { changed: false, had: null };
      },
    });
    const current = { ...FOOD, name: "Fun" };
    const again = { current, transferTo: "clubs" };
    expect(await call({ ...again, category: "fun" })).toEqual({
      deleted: false,
      category: { id: "fun", name: "Fun" },
      transferredTo: null,
      moved: null,
      automationsDeleted: 0,
      notes: null,
    });
    await call({ ...again, category: "other" });
    expect(asked).toEqual(["fun", "other"]);
  });
});
