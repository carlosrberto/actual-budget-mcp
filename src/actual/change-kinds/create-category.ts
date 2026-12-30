// Adds a category to a group (decision 0051). It is known by its name there:
// Actual gives it an id of its own, so a repeat finds it by that name.

import { checkNewCategory, findCategory } from "../category-rules.js";
import { ActualError } from "../errors.js";
import { isRecord, MALFORMED } from "../plain-data.js";
import type { CategoriesChanged, NewCategory } from "../types.js";
import { orderIn, positionFrom, putInPlace } from "./category-args.js";
import type { ChangeKind } from "./kind.js";

export const createCategory: ChangeKind<NewCategory, CategoriesChanged> = {
  parse(value) {
    if (!isRecord(value)) return MALFORMED;
    const { name, groupId, hidden } = value;
    const position =
      value.position === null ? null : positionFrom(value.position);
    return typeof name === "string" &&
      typeof groupId === "string" &&
      typeof hidden === "boolean" &&
      position !== MALFORMED
      ? { name, groupId, hidden, position }
      : MALFORMED;
  },

  // It has no id until Actual makes it.
  idsAsked: ({ groupId }) => [groupId],

  touched: ({ changed, id }) => (changed ? { ids: [id] } : null),

  async make(asked, copy) {
    const { name, groupId, hidden, position } = asked;
    const before = await copy.categoryGroups();
    const { group, doneId } = checkNewCategory(asked, before);
    if (doneId !== null) {
      return { changed: false, id: doneId, before, now: before };
    }
    let id = "";
    await copy.commit(async (write) => {
      id = await write.createCategory({
        name,
        groupId,
        hidden,
        income: group.income,
      });
      if (position === null) return;
      await putInPlace(
        id,
        position,
        () => orderIn(copy, groupId),
        (targetId) => write.moveCategory(id, groupId, targetId),
      );
    });
    return copy.readBack(async () => {
      const now = await copy.categoryGroups();
      if (findCategory(now, id) === null) {
        throw new ActualError("write-unconfirmed");
      }
      return { changed: true, id, before, now };
    });
  },
};
