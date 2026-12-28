// What the search finds: plain functions over the sections in search.json.

/** A doc's text from one heading to the next (layouts/home.search.json). */
export interface Section {
  readonly url: string;
  /** The page's name in the menu. */
  readonly page: string;
  /** Empty for what comes before a page's first heading. */
  readonly heading: string;
  readonly text: string;
}

const plain = (text: string) =>
  text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");

/** The words someone typed, each once. */
export function words(query: string): string[] {
  return [...new Set(plain(query).split(/\s+/).filter(Boolean))];
}

/** How well a section answers, or 0 when a word is nowhere in it. */
function score(section: Section, wanted: readonly string[]): number {
  const [page, heading, text] = [
    section.page,
    section.heading,
    section.text,
  ].map(plain) as [string, string, string];
  let total = 0;
  for (const word of wanted) {
    const points =
      (heading.includes(word) ? 8 : 0) +
      (page.includes(word) ? 4 : 0) +
      Math.min(text.split(word).length - 1, 4);
    if (points === 0) return 0;
    total += points;
  }
  return total;
}

/** The sections that have every word of the query, the best first. */
export function search(
  sections: readonly Section[],
  query: string,
  limit = 20,
): Section[] {
  const wanted = words(query);
  if (wanted.length === 0) return [];
  return sections
    .map((section) => ({ section, points: score(section, wanted) }))
    .filter(({ points }) => points > 0)
    .sort((a, b) => b.points - a.points)
    .slice(0, limit)
    .map(({ section }) => section);
}

export interface Piece {
  readonly text: string;
  readonly found: boolean;
}

/** Some of the text around the first word found, cut where words are. */
export function excerpt(text: string, query: string, length = 150): Piece[] {
  const wanted = words(query);
  const parts = text.split(/(\s+)/);
  const isFound = (part: string) =>
    wanted.some((word) => plain(part).includes(word));
  const first = Math.max(parts.findIndex(isFound), 0);
  // Up to four words before it; every other part is a space.
  const start = Math.max(first - (first % 2) - 8, 0);
  const pieces: Piece[] = start > 0 ? [{ text: "… ", found: false }] : [];
  let used = 0;
  let index = start;
  // It ends before a word, so after a space.
  for (
    ;
    index < parts.length && (used < length || index % 2 === 1);
    index += 1
  ) {
    const part = parts[index] as string;
    pieces.push({ text: part, found: isFound(part) });
    used += part.length;
  }
  if (index < parts.length) pieces.push({ text: "…", found: false });
  return pieces;
}
