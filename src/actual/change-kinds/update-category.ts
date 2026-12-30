// Renames, hides, shows and moves a category (decision 0051).

import {
  checkCategoryUpdate,
  findCategory,
  nameTakenAway,
} from "../category-rules.js";
import { ActualError } from "../errors.js";
import { isRecord, MALFORMED } from "../plain-data.js";
import type { CategoryUpdate, CategoryUpdated } from "../types.js";
import {
  categoryStateFrom,
  isFlagOrMissing,
  isTextOrMissing,
  orderIn,
  positionFrom,
  putInPlace,
} from "./category-args.js";
import type { ChangeKind } from "./kind.js";

function toFrom(value: unknown): CategoryUpdate["to"] | typeof MALFORMED {
  if (!isRecord(value)) return MALFORMED;
  const { name, groupId, hidden } = value;
  const position =
    value.position === undefined ? undefined : positionFrom(value.position);
  if (
    !isTextOrMissing(name) ||
    !isTextOrMissing(groupId) ||
    !isFlagOrMissing(hidden) ||
    position === MALFORMED
  ) {
    return MALFORMED;
  }
  return {
    ...(name === undefined ? {} : { name }),
    ...(groupId === undefined ? {} : { groupId }),
    ...(hidden === undefined ? {} : { hidden }),
    ...(position === undefined ? {} : { position }),
  };
}

export const updateCategory: ChangeKind<CategoryUpdate, CategoryUpdated> = {
  parse(value) {
    if (!isRecord(value) || typeof value.categoryId !== "string") {
      return MALFORMED;
    }
    const current = categoryStateFrom(value.current);
    const to = toFrom(value.to);
    return current === MALFORMED || to === MALFORMED
      ? MALFORMED
      : { categoryId: value.categoryId, current, to };
  },

  idsAsked: ({ categoryId }) => [categoryId],

  touched: ({ changed, id }) => (changed ? { ids: [id] } : null),

  async make(asked, copy) {
    const { categoryId: id, to } = asked;
    const before = await copy.categoryGroups();
    const todo = checkCategoryUpdate(asked, before);
    const name = nameTakenAway(asked, before);
    // Asked before anything is sent, so that failing to is no doubt about it.
    const automationsStopped =
      name === null ? 0 : await copy.percentagesNamed(name);
    if (todo === null) {
      return { changed: false, id, before, now: before, automationsStopped };
    }
    const { fields, move } = todo;
    await copy.commit(async (write) => {
      if (Object.keys(fields).length > 0) {
        await write.updateCategory(id, fields);
      }
      if (move === null) return;
      await putInPlace(
        id,
        move.position,
        () => orderIn(copy, move.groupId),
        (targetId) => write.moveCategory(id, move.groupId, targetId),
      );
    });
    return copy.readBack(async () => {
      const now = await copy.categoryGroups();
      const found = findCategory(now, id);
      // Someone else's change in the same second may have won. Its place among
      // the others is only said: any change of theirs moves it.
      if (
        found === null ||
        (to.name !== undefined && found.category.name !== to.name) ||
        (to.hidden !== undefined && found.category.hidden !== to.hidden) ||
        (to.groupId !== undefined && found.group.id !== to.groupId)
      ) {
        throw new ActualError("write-unconfirmed");
      }
      return { changed: true, id, before, now, automationsStopped };
    });
  },
};
