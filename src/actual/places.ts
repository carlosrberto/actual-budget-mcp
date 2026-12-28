// How a refusal names the items of a list it refuses: by their place in the
// list, from 0, grouped by reason, so that a hundred items at fault still fit
// in the reason a worker may send (`maxReason` of a change's kind). Plain
// code, used by the adapter and by the tools alike.

/** The most places named for one reason; the rest are counted. */
export const MAX_PLACES = 10;

/** An item at fault: its place in the list, and why, a fixed sentence. */
export interface AtFault {
  readonly index: number;
  readonly why: string;
}

/** `transactions[0, 3, 4]`, at most `MAX_PLACES` of them, and how many more. */
function placesOf(list: string, indexes: readonly number[]): string {
  const named = indexes.slice(0, MAX_PLACES).join(", ");
  const more = indexes.length - MAX_PLACES;
  return `${list}[${named}]${more > 0 ? ` and ${more} more` : ""}`;
}

/**
 * One sentence per reason, in the order of each reason's first place:
 * `transactions[0, 3]: why`. What doesn't fit in `room` characters is
 * counted, never cut in the middle.
 */
export function byReason(
  list: string,
  atFault: readonly AtFault[],
  room: number,
): string {
  const reasons = new Map<string, number[]>();
  for (const { index, why } of atFault) {
    reasons.set(why, [...(reasons.get(why) ?? []), index]);
  }
  const said: string[] = [];
  let length = 0;
  let left = atFault.length;
  // Room for the count of what isn't said, whatever it comes to.
  const tail = (count: number) => `And ${count} more, for other reasons.`;
  const budget = room - tail(atFault.length).length - 1;
  for (const [why, indexes] of reasons) {
    const sentence = `${placesOf(list, indexes)}: ${why}`;
    if (length + sentence.length + 1 > budget) break;
    said.push(sentence);
    length += sentence.length + 1;
    left -= indexes.length;
  }
  return [...said, ...(left > 0 ? [tail(left)] : [])].join(" ");
}
