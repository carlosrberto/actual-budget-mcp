// Deletes a category group with nothing in it (decision 0051).

import { checkGroupRemoval } from "../category-group-rules.js";
import { ActualError } from "../errors.js";
import { isRecord, MALFORMED } from "../plain-data.js";
import type { CategoryGroupRemoval, CategoryGroupRemoved } from "../types.js";
import { notFound } from "../write-rules.js";
import { groupStateFrom } from "./category-args.js";
import type { ChangeKind } from "./kind.js";

export const deleteCategoryGroup: ChangeKind<
  CategoryGroupRemoval,
  CategoryGroupRemoved
> = {
  parse(value) {
    if (!isRecord(value) || typeof value.groupId !== "string") return MALFORMED;
    const current = groupStateFrom(value.current);
    return current === MALFORMED
      ? MALFORMED
      : { groupId: value.groupId, current };
  },

  idsAsked: ({ groupId }) => [groupId],

  touched: ({ changed }, { groupId }) => (changed ? { ids: [groupId] } : null),

  async make(asked, copy) {
    const { groupId } = asked;
    const groups = await copy.categoryGroups();
    if (!groups.some(({ id }) => id === groupId)) {
      const deleted = await copy.deletedCategoryGroups();
      if (deleted.some(({ id }) => id === groupId)) return { changed: false };
      throw notFound("No category group has that id.");
    }
    checkGroupRemoval(asked, groups, await copy.rulesNaming(groupId));
    await copy.commit((write) => write.deleteCategoryGroup(groupId));
    return copy.readBack(async () => {
      const now = await copy.categoryGroups();
      if (now.some(({ id }) => id === groupId)) {
        throw new ActualError("write-unconfirmed");
      }
      return { changed: true };
    });
  },
};
