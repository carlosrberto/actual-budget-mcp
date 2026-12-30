// Comparing text as a person would: case and accents don't matter.

/** The text without case or accents. */
export function plain(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("en-US");
}

export function contains(text: string, search: string): boolean {
  return plain(text).includes(plain(search));
}
