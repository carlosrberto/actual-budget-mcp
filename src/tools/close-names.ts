// The names that a name matching nothing may have meant: said in the error,
// so that the person is asked about names that exist (decision 0051). None is
// ever taken for the one asked: an emoji or an accent may be all that tells
// two apart.

import { isUuid } from "../actual/ids.js";
import { plain } from "./text.js";

/** The most names an error suggests. */
const MAX_CLOSE = 5;

/** A longer name isn't said, nor looked for: an error stays short. */
const MAX_LENGTH = 100;

/** Shorter ones are inside too many names, unless they are a word of one. */
const MIN_PART = 3;

/** Its letters and digits alone, one space between words. */
const bare = (name: string) =>
  plain(name)
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** How many letters to add, remove or replace to make one the other. */
function distance(one: string, other: string): number {
  const [a, b] = [[...one], [...other]];
  let row = b.map((_, index) => index + 1);
  for (const [i, letter] of a.entries()) {
    let corner = i;
    let left = i + 1;
    row = row.map((above, j) => {
      const next = Math.min(
        above + 1,
        left + 1,
        corner + (b[j] === letter ? 0 : 1),
      );
      corner = above;
      left = next;
      return next;
    });
  }
  return row.at(-1) ?? a.length;
}

const holds = (whole: string, part: string) =>
  part.length >= MIN_PART
    ? whole.includes(part)
    : whole.split(" ").includes(part);

/** How far a name is from the one asked, both bare; null when not close. */
function rank(name: string, asked: string): number | null {
  if (name === "") return null;
  if (name === asked) return 0;
  if (holds(name, asked) || holds(asked, name)) return 1;
  const letters = distance(name, asked);
  return letters <= Math.max(name.length, asked.length) / 3
    ? 1 + letters
    : null;
}

/** Up to five of the names, the closest first, each once. */
export function closeNames(
  names: readonly string[],
  wanted: string,
): readonly string[] {
  const asked = wanted.length > MAX_LENGTH ? "" : bare(wanted);
  // An id is of something that isn't there: no name looks like it.
  if (asked === "" || isUuid(wanted)) return [];
  return [...new Set(names)]
    .filter((name) => name.length <= MAX_LENGTH)
    .flatMap((name) => {
      const far = rank(bare(name), asked);
      return far === null ? [] : [{ name, far }];
    })
    .sort((one, other) => one.far - other.far)
    .slice(0, MAX_CLOSE)
    .map(({ name }) => name);
}

/**
 * The end of an error that found nothing by that name; empty when none is
 * close. Names are the budget's text, so they are quoted, and said to be names.
 */
export function suggestClose(names: readonly string[], wanted: string): string {
  const close = closeNames(names, wanted);
  return close.length === 0
    ? ""
    : ` Close names in the budget: ${close.map((name) => JSON.stringify(name)).join(", ")}. Ask the person which one they mean.`;
}
