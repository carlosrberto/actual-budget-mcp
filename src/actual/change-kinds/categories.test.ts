// Adding, changing and deleting a category over a fake copy that keeps an
// order as Actual does: what is written, what stops it before it is sent, what
// makes it unconfirmed, and what the log is told (decision 0051).

import { describe, expect, it } from "vitest";
import { GROUPS } from "../../testing/budget.js";
import { ActualError } from "../errors.js";
import { MALFORMED } from "../plain-data.js";
import type {
  Category,
  CategoryGroup,
  CategoryRemoval,
  CategoryUpdate,
  CategoryUse,
  NewCategory,
} from "../types.js";
import { createCategory } from "./create-category.js";
import { deleteCategory } from "./delete-category.js";
import type { ChangeCopy, ChangeWriter } from "./kind.js";
import { updateCategory } from "./update-category.js";

type Lists = Map<string, Category[]>;

const USE: CategoryUse = {
  transactions: 0,
  budgeted: new Map(),
  rules: 0,
  automations: 0,
  percentagesOfIt: 0,
  note: null,
};

interface Given {
  /** What someone else does to the budget while the change is sent. */
  readonly meanwhile?: (lists: Lists) => void;
  /** How many moves do nothing. */
  readonly stuck?: number;
  readonly use?: Partial<CategoryUse>;
  /** What the other category has budgeted, before and then after. */
  readonly budgeted?: readonly ReadonlyMap<string, number>[];
  readonly deleted?: readonly string[];
}

function copyOf({
  meanwhile,
  stuck = 0,
  use,
  budgeted = [],
  deleted = [],
}: Given = {}) {
  const lists: Lists = new Map(
    GROUPS.map((group) => [group.id, [...group.categories]]),
  );
  const written: unknown[][] = [];
  let sent = 0;
  let toStick = stuck;
  const amounts = [...budgeted];
  const takeOut = (id: string): Category | undefined => {
    for (const list of lists.values()) {
      const place = list.findIndex((item) => item.id === id);
      if (place !== -1) return list.splice(place, 1)[0];
    }
    return undefined;
  };
  const write: Partial<ChangeWriter> = {
    createCategory: async (made) => {
      written.push(["create", made]);
      const { name, groupId, hidden, income } = made;
      lists.get(groupId)?.unshift({ id: "made", name, hidden, income });
      return "made";
    },
    updateCategory: async (id, fields) => {
      written.push(["update", id, fields]);
      for (const list of lists.values()) {
        const place = list.findIndex((item) => item.id === id);
        const was = list[place];
        if (was !== undefined) list[place] = { ...was, ...fields };
      }
    },
    moveCategory: async (id, groupId, targetId) => {
      written.push(["move", id, groupId, targetId]);
      if (toStick > 0) {
        toStick -= 1;
        return;
      }
      const item = takeOut(id);
      const list = lists.get(groupId) ?? [];
      const place = list.findIndex((other) => other.id === targetId);
      if (item) list.splice(place === -1 ? list.length : place, 0, item);
    },
    deleteCategory: async (id, transferToId) => {
      written.push(["delete", id, transferToId]);
      takeOut(id);
    },
  };
  const copy: Partial<ChangeCopy> = {
    categoryGroups: async (): Promise<readonly CategoryGroup[]> =>
      GROUPS.map((group) => ({
        ...group,
        categories: [...(lists.get(group.id) ?? [])],
      })),
    deletedCategories: async () =>
      deleted.map((id) => ({ id, name: id, groupId: "daily" })),
    categoryUse: async () => ({ ...USE, ...use }),
    percentagesNamed: async (name) => (name === "Salary" ? 2 : 0),
    budgetedByMonth: async () => amounts.shift() ?? new Map(),
    commit: async (make) => {
      await make(write as ChangeWriter);
      sent += 1;
      meanwhile?.(lists);
    },
    readBack: (read) =>
      read().catch(() => {
        throw new ActualError("write-unconfirmed");
      }),
  };
  return { copy: copy as ChangeCopy, written, sent: () => sent };
}

const namesIn = (groups: readonly CategoryGroup[], id: string) =>
  groups.find((group) => group.id === id)?.categories.map(({ name }) => name);

const BOOKS: NewCategory = {
  name: "Books",
  groupId: "daily",
  hidden: false,
  position: null,
};
const FOOD = { name: "Food", groupId: "daily", hidden: false };

describe("creating one", () => {
  it("takes its group's kind, and stays where Actual puts it", async () => {
    const { copy, written } = copyOf();
    const asked = { ...BOOKS, groupId: "in" };
    const made = await createCategory.make(asked, copy);
    expect(written).toEqual([
      ["create", { name: "Books", groupId: "in", hidden: false, income: true }],
    ]);
    expect(made).toMatchObject({ changed: true, id: "made" });
    expect(namesIn(made.now, "in")).toEqual(["Books", "Salary"]);
    expect(createCategory.touched(made, asked)).toEqual({ ids: ["made"] });
  });

  it("then moves it where it was asked, in the same change", async () => {
    const { copy, sent } = copyOf();
    const made = await createCategory.make(
      { ...BOOKS, position: { after: "food" } },
      copy,
    );
    expect(namesIn(made.now, "daily")).toEqual(["Food", "Books", "Pets"]);
    expect(sent()).toBe(1);
  });

  it("finds it when repeated, and logs nothing", async () => {
    const { copy, written } = copyOf();
    const asked = { ...BOOKS, name: "Food" };
    const again = await createCategory.make(asked, copy);
    expect(again).toMatchObject({ changed: false, id: "food" });
    expect(written).toEqual([]);
    expect(createCategory.touched(again, asked)).toBeNull();
    expect(createCategory.idsAsked(asked)).toEqual(["daily"]);
  });

  it("is unconfirmed when it isn't there afterwards", async () => {
    const { copy } = copyOf({ meanwhile: (lists) => lists.set("daily", []) });
    await expect(createCategory.make(BOOKS, copy)).rejects.toMatchObject({
      code: "write-unconfirmed",
    });
  });
});

describe("changing one", () => {
  const asked = (to: CategoryUpdate["to"]): CategoryUpdate => ({
    categoryId: "food",
    current: FOOD,
    to,
  });

  it("writes the fields, then moves it, in one change", async () => {
    const { copy, written, sent } = copyOf();
    const done = await updateCategory.make(
      asked({ name: "Meals", groupId: "past", position: "start" }),
      copy,
    );
    expect(written).toEqual([
      ["update", "food", { name: "Meals" }],
      ["move", "food", "past", "clubs"],
    ]);
    expect(sent()).toBe(1);
    expect(namesIn(done.before, "daily")).toEqual(["Food", "Pets"]);
    expect(namesIn(done.now, "past")).toEqual(["Meals", "Clubs"]);
    expect(updateCategory.touched(done, asked({}))).toEqual({ ids: ["food"] });
  });

  it("moves again when the first left it elsewhere, and gives up unsent", async () => {
    const once = copyOf({ stuck: 1 });
    const done = await updateCategory.make(
      asked({ position: "end" }),
      once.copy,
    );
    expect(once.written).toHaveLength(2);
    expect(namesIn(done.now, "daily")).toEqual(["Pets", "Food"]);
    const never = copyOf({ stuck: 2 });
    await expect(
      updateCategory.make(asked({ position: "end" }), never.copy),
    ).rejects.toMatchObject({ code: "actual-error" });
    expect(never.sent()).toBe(0);
  });

  it("counts the automations that a new name for income stops", async () => {
    const { copy, sent } = copyOf();
    const rename: CategoryUpdate = {
      categoryId: "salary",
      current: { name: "Salary", groupId: "in", hidden: false },
      to: { name: "Wages" },
    };
    for (const changed of [true, false]) {
      expect(await updateCategory.make(rename, copy)).toMatchObject({
        changed,
        automationsStopped: 2,
      });
    }
    expect(sent()).toBe(1);
    const moved = { ...rename, to: { hidden: true } };
    const current = { ...rename.current, name: "Wages" };
    expect(
      await updateCategory.make({ ...moved, current }, copy),
    ).toMatchObject({ changed: true, automationsStopped: 0 });
  });

  it("sends nothing for a repeat", async () => {
    const { copy, sent } = copyOf();
    const again = await updateCategory.make(
      { ...asked({ name: "Food" }), current: { ...FOOD, name: "Meals" } },
      copy,
    );
    expect(again.changed).toBe(false);
    expect(sent()).toBe(0);
    expect(updateCategory.touched(again, asked({}))).toBeNull();
  });

  it.each<[string, (lists: Lists) => void]>([
    [
      "has another name",
      (lists) => {
        const [food] = lists.get("daily") ?? [];
        if (food) lists.set("daily", [{ ...food, name: "Other" }]);
      },
    ],
    ["is gone", (lists) => lists.set("daily", [])],
  ])("is unconfirmed when it %s afterwards", async (_, meanwhile) => {
    const { copy } = copyOf({ meanwhile });
    await expect(
      updateCategory.make(asked({ name: "Meals" }), copy),
    ).rejects.toMatchObject({ code: "write-unconfirmed" });
  });
});

describe("deleting one", () => {
  const asked: CategoryRemoval = {
    categoryId: "food",
    current: FOOD,
    transferToId: "clubs",
    deleteAutomations: false,
  };
  const HAD = new Map([
    ["2026-10", 500],
    ["2026-11", 300],
  ]);
  const use = { transactions: 3, budgeted: HAD, rules: 1, note: "why" };

  it("gives what it had to the other, and says how much", async () => {
    const { copy, written } = copyOf({
      use,
      budgeted: [
        new Map([
          ["2026-11", -300],
          ["2026-12", 9],
        ]),
        new Map([
          ["2026-10", 500],
          ["2026-12", 9],
        ]),
      ],
    });
    const done = await deleteCategory.make(asked, copy);
    expect(written).toEqual([["delete", "food", "clubs"]]);
    expect(done).toEqual({
      changed: true,
      had: {
        transactions: 3,
        budgetedMonths: 2,
        rules: 1,
        automations: 0,
        note: "why",
      },
    });
    expect(deleteCategory.touched(done, asked)).toEqual({
      ids: ["food", "clubs"],
    });
  });

  it("sends nothing when a month's amount didn't get there", async () => {
    const { copy, sent } = copyOf({
      use,
      budgeted: [new Map(), new Map([["2026-10", 500]])],
    });
    await expect(deleteCategory.make(asked, copy)).rejects.toMatchObject({
      code: "actual-error",
    });
    expect(sent()).toBe(0);
  });

  it("finds it deleted when repeated, and refuses one that never was", async () => {
    const gone = { ...asked, categoryId: "gone" };
    const { copy, sent } = copyOf({ deleted: ["gone"] });
    const again = await deleteCategory.make(gone, copy);
    expect(again).toEqual({ changed: false, had: null });
    expect(deleteCategory.touched(again, gone)).toBeNull();
    await expect(
      deleteCategory.make({ ...asked, categoryId: "never" }, copy),
    ).rejects.toMatchObject({ code: "not-found" });
    expect(sent()).toBe(0);
  });

  it("is unconfirmed when the other is gone afterwards", async () => {
    const { copy } = copyOf({ meanwhile: (lists) => lists.set("past", []) });
    await expect(deleteCategory.make(asked, copy)).rejects.toMatchObject({
      code: "write-unconfirmed",
    });
  });
});

describe("what another process sent", () => {
  const without = (value: object, field: string) => ({
    ...value,
    [field]: undefined,
  });

  it("is taken by its known fields, and dropped with any missing", () => {
    const update: CategoryUpdate = {
      categoryId: "food",
      current: FOOD,
      to: { name: "Meals", hidden: true, position: { before: "pets" } },
    };
    const removal: CategoryRemoval = {
      categoryId: "food",
      current: FOOD,
      transferToId: null,
      deleteAutomations: true,
    };
    expect(createCategory.parse({ ...BOOKS, note: "x" })).toEqual(BOOKS);
    expect(updateCategory.parse({ ...update, note: "x" })).toEqual(update);
    expect(deleteCategory.parse({ ...removal, note: "x" })).toEqual(removal);
    for (const [kind, value] of [
      [createCategory, BOOKS],
      [updateCategory, update],
      [deleteCategory, removal],
    ] as const) {
      expect(kind.parse(null)).toBe(MALFORMED);
      for (const field of Object.keys(value)) {
        expect(kind.parse(without(value, field)), field).toBe(MALFORMED);
      }
    }
    for (const field of Object.keys(FOOD)) {
      const current = without(FOOD, field);
      expect(updateCategory.parse({ ...update, current })).toBe(MALFORMED);
    }
    for (const to of [
      { name: 1 },
      { groupId: null },
      { hidden: "yes" },
      { position: "middle" },
      { position: { before: "a", after: "b" } },
      { position: {} },
    ]) {
      expect(updateCategory.parse({ ...update, to })).toBe(MALFORMED);
    }
  });
});
