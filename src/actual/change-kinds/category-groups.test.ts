// Adding, changing and deleting a category group over a fake copy: what is
// written, what a repeat finds, what makes it unconfirmed, and what the log is
// told (decision 0051).

import { describe, expect, it } from "vitest";
import { GROUPS } from "../../testing/budget.js";
import { ActualError } from "../errors.js";
import { MALFORMED } from "../plain-data.js";
import type { CategoryGroup } from "../types.js";
import { createCategoryGroup } from "./create-category-group.js";
import { deleteCategoryGroup } from "./delete-category-group.js";
import type { ChangeCopy, ChangeWriter } from "./kind.js";
import { updateCategoryGroup } from "./update-category-group.js";

interface Given {
  /** The groups there are once the change was sent, if not what it made. */
  readonly afterwards?: (
    groups: readonly CategoryGroup[],
  ) => readonly CategoryGroup[];
  readonly deleted?: readonly string[];
}

function copyOf({ afterwards, deleted = [] }: Given = {}) {
  // Past has nothing in it.
  let groups = GROUPS.map((group) =>
    group.id === "past" ? { ...group, categories: [] } : group,
  );
  const written: unknown[][] = [];
  let sent = 0;
  const write: Partial<ChangeWriter> = {
    createCategoryGroup: async (made) => {
      written.push(["create", made]);
      groups.push({ ...made, id: "made", income: false, categories: [] });
      return "made";
    },
    updateCategoryGroup: async (id, fields) => {
      written.push(["update", id, fields]);
      groups = groups.map((group) =>
        group.id === id ? { ...group, ...fields } : group,
      );
    },
    moveCategoryGroup: async (id, targetId) => {
      written.push(["move", id, targetId]);
      const moved = groups.filter((group) => group.id === id);
      const others = groups.filter((group) => group.id !== id);
      const place = others.findIndex((group) => group.id === targetId);
      others.splice(place === -1 ? others.length : place, 0, ...moved);
      groups = others;
    },
    deleteCategoryGroup: async (id) => {
      written.push(["delete", id]);
      groups = groups.filter((group) => group.id !== id);
    },
  };
  const copy: Partial<ChangeCopy> = {
    categoryGroups: async () => [...groups],
    deletedCategoryGroups: async () => deleted.map((id) => ({ id, name: id })),
    rulesNaming: async () => 0,
    commit: async (make) => {
      await make(write as ChangeWriter);
      sent += 1;
      if (afterwards) groups = [...afterwards(groups)];
    },
    readBack: (read) =>
      read().catch(() => {
        throw new ActualError("write-unconfirmed");
      }),
  };
  return { copy: copy as ChangeCopy, written, sent: () => sent };
}

const spending = (groups: readonly CategoryGroup[]) =>
  groups.filter(({ income }) => !income).map(({ name }) => name);
const UNCONFIRMED = { code: "write-unconfirmed" };
const TRIPS = { name: "Trips", hidden: false, position: null };
const DAILY = { name: "Daily", hidden: false };
const PAST = { groupId: "past", current: { name: "Past", hidden: true } };

describe("creating a group", () => {
  it("leaves it last, or moves it among the spending ones", async () => {
    const last = copyOf();
    const made = await createCategoryGroup.make(TRIPS, last.copy);
    expect(last.written).toEqual([
      ["create", { name: "Trips", hidden: false }],
    ]);
    expect(spending(made.now)).toEqual(["Daily", "Past", "Trips"]);
    expect(createCategoryGroup.touched(made, TRIPS)).toEqual({ ids: ["made"] });
    const placed = copyOf();
    const asked = { ...TRIPS, position: { after: "daily" } };
    const { now } = await createCategoryGroup.make(asked, placed.copy);
    expect(spending(now)).toEqual(["Daily", "Trips", "Past"]);
    expect(placed.sent()).toBe(1);
  });

  it("finds it when repeated, and is unconfirmed when it isn't there", async () => {
    const { copy, sent } = copyOf();
    const asked = { ...TRIPS, name: "Daily" };
    const again = await createCategoryGroup.make(asked, copy);
    expect(again).toMatchObject({ changed: false, id: "daily" });
    expect(createCategoryGroup.touched(again, asked)).toBeNull();
    expect(createCategoryGroup.idsAsked(asked)).toEqual([]);
    expect(sent()).toBe(0);
    const lost = copyOf({ afterwards: () => GROUPS });
    await expect(
      createCategoryGroup.make(TRIPS, lost.copy),
    ).rejects.toMatchObject(UNCONFIRMED);
  });
});

describe("changing a group", () => {
  const asked = {
    groupId: "daily",
    current: DAILY,
    to: { name: "Usual", hidden: true, position: "end" },
  } as const;

  it("writes the fields, then moves it, once", async () => {
    const { copy, written, sent } = copyOf();
    const done = await updateCategoryGroup.make(asked, copy);
    expect(written).toEqual([
      ["update", "daily", { name: "Usual", hidden: true }],
      ["move", "daily", null],
    ]);
    expect(sent()).toBe(1);
    expect(spending(done.before)).toEqual(["Daily", "Past"]);
    expect(spending(done.now)).toEqual(["Past", "Usual"]);
    expect(updateCategoryGroup.touched(done, asked)).toEqual({
      ids: ["daily"],
    });
    const again = await updateCategoryGroup.make(asked, copy);
    expect(again.changed).toBe(false);
    expect(sent()).toBe(1);
    expect(updateCategoryGroup.touched(again, asked)).toBeNull();
  });

  it("is unconfirmed when someone else's change won", async () => {
    const { copy } = copyOf({ afterwards: () => GROUPS });
    await expect(updateCategoryGroup.make(asked, copy)).rejects.toMatchObject(
      UNCONFIRMED,
    );
  });
});

describe("deleting a group", () => {
  it("deletes it alone, and finds it deleted when repeated", async () => {
    const { copy, written, sent } = copyOf({ deleted: ["past"] });
    const done = await deleteCategoryGroup.make(PAST, copy);
    expect(done).toEqual({ changed: true });
    expect(deleteCategoryGroup.touched(done, PAST)).toEqual({ ids: ["past"] });
    const again = await deleteCategoryGroup.make(PAST, copy);
    expect(again).toEqual({ changed: false });
    expect(deleteCategoryGroup.touched(again, PAST)).toBeNull();
    expect(written).toEqual([["delete", "past"]]);
    expect(sent()).toBe(1);
  });

  it("refuses one that never was, and is unconfirmed when it stays", async () => {
    await expect(
      deleteCategoryGroup.make({ ...PAST, groupId: "never" }, copyOf().copy),
    ).rejects.toMatchObject({ code: "not-found" });
    await expect(
      deleteCategoryGroup.make(PAST, copyOf({ afterwards: () => GROUPS }).copy),
    ).rejects.toMatchObject(UNCONFIRMED);
  });
});

it("takes what another process sent by its known fields", () => {
  const update = {
    groupId: "daily",
    current: DAILY,
    to: { hidden: true, position: { after: "past" } },
  };
  for (const [kind, value] of [
    [createCategoryGroup, TRIPS],
    [updateCategoryGroup, update],
    [deleteCategoryGroup, PAST],
  ] as const) {
    expect(kind.parse({ ...value, note: "x" })).toEqual(value);
    expect(kind.parse(null)).toBe(MALFORMED);
    for (const field of Object.keys(value)) {
      expect(kind.parse({ ...value, [field]: undefined }), field).toBe(
        MALFORMED,
      );
    }
  }
  for (const to of [{ name: 1 }, { hidden: "yes" }, { position: {} }]) {
    expect(updateCategoryGroup.parse({ ...update, to })).toBe(MALFORMED);
  }
  const current = { name: "Daily" };
  expect(deleteCategoryGroup.parse({ ...PAST, current })).toBe(MALFORMED);
});
