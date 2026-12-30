// Renames, hides, shows and moves a category group (decision 0051).

import { checkGroupUpdate, groupOrder } from "../category-group-rules.js";
import { ActualError } from "../errors.js";
import { isRecord, MALFORMED } from "../plain-data.js";
import type { CategoriesChanged, CategoryGroupUpdate } from "../types.js";
import {
  groupStateFrom,
  isFlagOrMissing,
  isTextOrMissing,
  positionFrom,
  putInPlace,
} from "./category-args.js";
import type { ChangeKind } from "./kind.js";

function toFrom(value: unknown): CategoryGroupUpdate["to"] | typeof MALFORMED {
  if (!isRecord(value)) return MALFORMED;
  const { name, hidden } = value;
  const position =
    value.position === undefined ? undefined : positionFrom(value.position);
  if (
    !isTextOrMissing(name) ||
    !isFlagOrMissing(hidden) ||
    position === MALFORMED
  ) {
    return MALFORMED;
  }
  return {
    ...(name === undefined ? {} : { name }),
    ...(hidden === undefined ? {} : { hidden }),
    ...(position === undefined ? {} : { position }),
  };
}

export const updateCategoryGroup: ChangeKind<
  CategoryGroupUpdate,
  CategoriesChanged
> = {
  parse(value) {
    if (!isRecord(value) || typeof value.groupId !== "string") return MALFORMED;
    const current = groupStateFrom(value.current);
    const to = toFrom(value.to);
    return current === MALFORMED || to === MALFORMED
      ? MALFORMED
      : { groupId: value.groupId, current, to };
  },

  idsAsked: ({ groupId }) => [groupId],

  touched: ({ changed, id }) => (changed ? { ids: [id] } : null),

  async make(asked, copy) {
    const { groupId: id, to } = asked;
    const before = await copy.categoryGroups();
    const todo = checkGroupUpdate(asked, before);
    if (todo === null) return { changed: false, id, before, now: before };
    const { fields, position } = todo;
    const income = before.some((group) => group.id === id && group.income);
    await copy.commit(async (write) => {
      if (Object.keys(fields).length > 0) {
        await write.updateCategoryGroup(id, fields);
      }
      if (position === null) return;
      await putInPlace(
        id,
        position,
        async () => groupOrder(await copy.categoryGroups(), income),
        (targetId) => write.moveCategoryGroup(id, targetId),
      );
    });
    return copy.readBack(async () => {
      const now = await copy.categoryGroups();
      const group = now.find((item) => item.id === id);
      // As for a category, its place is only said.
      if (
        group === undefined ||
        (to.name !== undefined && group.name !== to.name) ||
        (to.hidden !== undefined && group.hidden !== to.hidden)
      ) {
        throw new ActualError("write-unconfirmed");
      }
      return { changed: true, id, before, now };
    });
  },
};
