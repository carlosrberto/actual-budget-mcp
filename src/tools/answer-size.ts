// How long an answer by month may get. Its lines times its months can
// pass what a client takes (paging.ts says what that is), so it is held
// under this many characters of JSON, with room left for the rest.

import { ToolFailure } from "./types.js";

export const MAX_CHARS = 40_000;

/** The first items that fit, in their order. */
export function fitting<T>(
  items: readonly T[],
  maxChars: number = MAX_CHARS,
): readonly T[] {
  let used = 0;
  const past = items.findIndex((item) => {
    used += JSON.stringify(item).length + 1;
    return used > maxChars;
  });
  return past === -1 ? items : items.slice(0, past);
}

/** For what can't be cut without misleading: refuses it, saying `instead`. */
export function checkFits(items: readonly unknown[], instead: string): void {
  if (fitting(items).length < items.length) {
    throw new ToolFailure(
      "invalid-request",
      `That is too much for one answer. ${instead}`,
    );
  }
}
