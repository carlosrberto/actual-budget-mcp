// Adds a spending group (decision 0051). It is known by its name in the
// budget, which a repeat finds it by.

import { checkNewGroup, groupOrder } from "../category-group-rules.js";
import { ActualError } from "../errors.js";
import { isRecord, MALFORMED } from "../plain-data.js";
import type { CategoriesChanged, NewCategoryGroup } from "../types.js";
import { positionFrom, putInPlace } from "./category-args.js";
import type { ChangeKind } from "./kind.js";

export const createCategoryGroup: ChangeKind<
  NewCategoryGroup,
  CategoriesChanged
> = {
  parse(value) {
    if (!isRecord(value)) return MALFORMED;
    const { name, hidden } = value;
    const position =
      value.position === null ? null : positionFrom(value.position);
    return typeof name === "string" &&
      typeof hidden === "boolean" &&
      position !== MALFORMED
      ? { name, hidden, position }
      : MALFORMED;
  },

  // It has no id until Actual makes it, and nothing else is touched.
  idsAsked: () => [],

  touched: ({ changed, id }) => (changed ? { ids: [id] } : null),

  async make(asked, copy) {
    const { name, hidden, position } = asked;
    const before = await copy.categoryGroups();
    const doneId = checkNewGroup(asked, before);
    if (doneId !== null) {
      return { changed: false, id: doneId, before, now: before };
    }
    let id = "";
    await copy.commit(async (write) => {
      id = await write.createCategoryGroup({ name, hidden });
      if (position === null) return;
      await putInPlace(
        id,
        position,
        async () => groupOrder(await copy.categoryGroups(), false),
        (targetId) => write.moveCategoryGroup(id, targetId),
      );
    });
    return copy.readBack(async () => {
      const now = await copy.categoryGroups();
      if (!now.some((group) => group.id === id)) {
        throw new ActualError("write-unconfirmed");
      }
      return { changed: true, id, before, now };
    });
  },
};
