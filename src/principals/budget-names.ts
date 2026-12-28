// What a person calls each of their budgets, and what the log calls it.
// A name is the person's private text: it goes to their own client and
// nowhere else. The log has a budget's id, which says nothing of it.

import { createHash } from "node:crypto";

const MAX_NAME = 50;

/**
 * One line of printable text, with no space around it. Hidden characters
 * (`\p{C}`) are refused as they can make two names look the same, or turn
 * the text around them; the joiner inside some emoji is one.
 */
const NAME = new RegExp(`^[^\\p{C}\\p{Zl}\\p{Zp}]{1,${MAX_NAME}}$`, "u");

/** What a name may be, for a refusal: it never repeats the one refused. */
export const NAME_RULE = `one line of text, up to ${MAX_NAME} characters, with no spaces around it, and no hidden characters (an emoji made of several, such as a family, has them)`;

/**
 * A name as it is kept, or null for text that can't be one. The same
 * letters can be written with different code points (NFC and NFD); one
 * form is kept, so that a name that looks the same is the same.
 */
export function budgetName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.normalize("NFC");
  return NAME.test(name) && name.trim() === name ? name : null;
}

/** What two names share when a person could take one for the other. */
export function nameKey(name: string): string {
  return name
    .normalize("NFKC")
    .toLocaleLowerCase("en-US")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * The log's name for a budget: always the same for one budget, whatever it
 * is called and wherever it is in a list. It is a hash of the Sync ID, so
 * whoever runs the server can tell which budget it is, and nobody else.
 */
export function budgetId(syncId: string): string {
  // Ids that differ only in case are one here, so that they are refused as
  // one budget given twice.
  const hash = createHash("sha256").update(syncId.toLowerCase());
  return `b-${hash.digest("hex").slice(0, 12)}`;
}

export interface NamedBudget {
  readonly id: string;
  /** Null only for someone's one budget, which needs none. */
  readonly name: string | null;
}

/**
 * What stops a list of budgets from being told apart, or null: none at all,
 * the same one twice, or one of several without a name of its own.
 */
export function budgetsProblem(
  budgets: readonly NamedBudget[],
): "none" | "same-budget" | "no-name" | "same-name" | null {
  if (budgets.length === 0) return "none";
  if (budgets.length === 1) return null;
  const names = budgets.flatMap(({ name }) => (name === null ? [] : [name]));
  if (new Set(budgets.map(({ id }) => id)).size < budgets.length) {
    return "same-budget";
  }
  if (names.length < budgets.length) return "no-name";
  return new Set(names.map(nameKey)).size < names.length ? "same-name" : null;
}
