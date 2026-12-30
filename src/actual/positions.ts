// Where an item goes in a list that Actual keeps in order, as plain code over
// the ids in that order.
//
// Read in Actual 26.12.0 (loot-core's src/server/db/sort.ts and index.ts, in
// @actual-app/api's dist/index.js): moving a category, or a group, puts it
// before the target it is given; no target, or one that isn't in the list, is
// the end (`shoveSortOrders`). The list it works from has the moved item in it
// too, so "after X" is before the next one that isn't the item itself.

import type { Position } from "./types.js";
import { invalid } from "./write-rules.js";

/** The one it goes next to; null for either end. */
export const neighbourOf = (position: Position): string | null =>
  typeof position === "string"
    ? null
    : "before" in position
      ? position.before
      : position.after;

/** Throws unless what it goes next to is another of the list. */
export function checkPosition(
  order: readonly string[],
  id: string | null,
  position: Position,
): void {
  const next = neighbourOf(position);
  if (next === null) return;
  if (next === id) {
    throw invalid(
      "`position` names the very one to place: give another to put it next to. Nothing was changed.",
    );
  }
  if (!order.includes(next)) {
    throw invalid(
      "What `position` names isn't in the list it goes in. Nothing was changed.",
    );
  }
}

/** The one to put it before, as Actual takes it; null for the end. */
export function targetOf(
  order: readonly string[],
  id: string,
  position: Position,
): string | null {
  const others = order.filter((item) => item !== id);
  if (position === "start") return others[0] ?? null;
  if (position === "end") return null;
  if ("before" in position) return position.before;
  return others[others.indexOf(position.after) + 1] ?? null;
}

/** Whether it is there already. */
export function isAt(
  order: readonly string[],
  id: string,
  position: Position,
): boolean {
  const place = order.indexOf(id);
  if (place === -1) return false;
  if (position === "start") return place === 0;
  if (position === "end") return place === order.length - 1;
  return "before" in position
    ? order[place + 1] === position.before
    : order[place - 1] === position.after;
}
