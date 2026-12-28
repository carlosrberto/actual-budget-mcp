// How long an answer by month may get. Its lines times its months can
// pass what a client takes (paging.ts says what that is), so the whole of
// it is held to this many characters of JSON.

import { ToolFailure } from "./types.js";

export const MAX_CHARS = 40_000;

const lengthOf = (value: unknown) => JSON.stringify(value).length;

/** The first items that fit next to the rest of the answer, in their order. */
export function fitting<T>(items: readonly T[], rest: unknown): readonly T[] {
  let used = lengthOf(rest);
  const past = items.findIndex((item) => {
    used += lengthOf(item) + 1;
    return used > MAX_CHARS;
  });
  return past === -1 ? items : items.slice(0, past);
}

/** An answer that can't be cut without misleading: refused, saying `instead`. */
export function checkFits<T>(answer: T, instead: string): T {
  if (lengthOf(answer) > MAX_CHARS) {
    throw new ToolFailure(
      "invalid-request",
      `That is too much for one answer. ${instead}`,
    );
  }
  return answer;
}
