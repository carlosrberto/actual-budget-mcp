// What creating and deleting an automation share: the category it is of, and
// saving its list whole, as Actual does.

import { idsOf } from "../automation-list.js";
import { editableList } from "../automation-rules.js";
import type { StoredAutomation } from "../automation-terms.js";
import { ActualError } from "../errors.js";
import type { AutomationsChanged } from "../types.js";
import type { ChangeCopy } from "./kind.js";

export interface CategoryAsked {
  readonly categoryId: string;
  /** The month to work it out for, and to set the category's goal in. */
  readonly month: string;
}

/** The category's list, once it is sure that it can be changed. */
export async function listToChange(copy: ChangeCopy, categoryId: string) {
  const category = await copy.storedAutomations(categoryId);
  return { category, list: editableList(category) };
}

async function asItIs(
  copy: ChangeCopy,
  { categoryId, month }: CategoryAsked,
): Promise<Pick<AutomationsChanged, "now" | "shownInActual">> {
  const { categories, shownInActual } = await copy.workOutAutomations(
    month,
    categoryId,
  );
  const [now] = categories;
  if (now === undefined) throw new ActualError("actual-error");
  return { now, shownInActual };
}

/** Nothing was sent: the category is as the call leaves it. */
export async function alreadySo(
  copy: ChangeCopy,
  asked: CategoryAsked,
): Promise<AutomationsChanged> {
  return { changed: false, removed: null, ...(await asItIs(copy, asked)) };
}

/**
 * Saves the list, and reads it again. The sync that sends it also brings what
 * others changed, and Actual keeps the latest list whole: with one saved in
 * the app in the same second, ours may be gone, so it isn't confirmed.
 */
export async function saveList(
  copy: ChangeCopy,
  asked: CategoryAsked,
  list: readonly StoredAutomation[],
): Promise<AutomationsChanged> {
  const { categoryId, month } = asked;
  await copy.commit((write) => write.setAutomations(categoryId, list, month));
  return copy.readBack(async () => {
    const saved = await copy.storedAutomations(categoryId);
    const ids = saved?.managed && saved.stored ? idsOf(saved.stored) : null;
    if (JSON.stringify(ids) !== JSON.stringify(idsOf(list))) {
      throw new ActualError("write-unconfirmed");
    }
    return { changed: true, removed: null, ...(await asItIs(copy, asked)) };
  });
}
