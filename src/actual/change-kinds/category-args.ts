// What the changes of a category and of a group share: their arguments as they
// came from another process, checked, and putting something in its place in a
// list.

import { orderOf } from "../category-rules.js";
import { ActualError } from "../errors.js";
import { isRecord, MALFORMED } from "../plain-data.js";
import { isAt, targetOf } from "../positions.js";
import type { CategoryGroupState, CategoryState, Position } from "../types.js";
import type { ChangeCopy } from "./kind.js";

export function positionFrom(value: unknown): Position | typeof MALFORMED {
  if (value === "start" || value === "end") return value;
  if (!isRecord(value)) return MALFORMED;
  const { before, after } = value;
  if (typeof before === "string" && after === undefined) return { before };
  if (typeof after === "string" && before === undefined) return { after };
  return MALFORMED;
}

export function categoryStateFrom(
  value: unknown,
): CategoryState | typeof MALFORMED {
  if (!isRecord(value)) return MALFORMED;
  const { name, groupId, hidden } = value;
  return typeof name === "string" &&
    typeof groupId === "string" &&
    typeof hidden === "boolean"
    ? { name, groupId, hidden }
    : MALFORMED;
}

export function groupStateFrom(
  value: unknown,
): CategoryGroupState | typeof MALFORMED {
  if (!isRecord(value)) return MALFORMED;
  const { name, hidden } = value;
  return typeof name === "string" && typeof hidden === "boolean"
    ? { name, hidden }
    : MALFORMED;
}

export const isTextOrMissing = (value: unknown): value is string | undefined =>
  value === undefined || typeof value === "string";

export const isFlagOrMissing = (value: unknown): value is boolean | undefined =>
  value === undefined || typeof value === "boolean";

/** The categories of a group, in order; none for a group that isn't there. */
export async function orderIn(copy: ChangeCopy, groupId: string) {
  const groups = await copy.categoryGroups();
  return orderOf(groups.find(({ id }) => id === groupId)?.categories ?? []);
}

/**
 * Moves an item to its place in the copy, and makes sure that it is there
 * before anything is sent. Two items with one same place in what Actual stores
 * leave no room between them: moving the first time makes it (`shoveSortOrders`
 * shifts those after), and the second puts the item in it.
 */
export async function putInPlace(
  id: string,
  position: Position,
  readOrder: () => Promise<readonly string[]>,
  moveBefore: (targetId: string | null) => Promise<void>,
): Promise<void> {
  for (let tries = 0; tries < 2; tries += 1) {
    await moveBefore(targetOf(await readOrder(), id, position));
    if (isAt(await readOrder(), id, position)) return;
  }
  throw new ActualError("actual-error", {
    reason: "Actual put it in another place, so nothing was sent.",
  });
}
