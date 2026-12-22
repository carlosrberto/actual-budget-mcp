// Finding what an argument names, by id or by name, and naming what a
// row refers to by id. A name that matches nothing, or more than one
// thing, is a failure, never a guess or an empty answer; the failure
// doesn't repeat the argument.

import * as z from "zod";
import { ToolFailure } from "./types.js";

export interface Named {
  readonly id: string;
  readonly name: string;
}

/** What an argument can name, and the tool that lists them. */
const LISTED_BY = {
  account: "list_accounts (with includeClosed)",
  category: "list_categories (with includeHidden)",
  payee: "list_payees (with includeTransfers)",
} as const;

export type Kind = keyof typeof LISTED_BY;

export function namedInput(kind: Kind) {
  return z
    .string()
    .min(1)
    .describe(
      `The ${kind}'s id, or its exact name (upper or lower case). One that matches nothing, or several, is an error.`,
    );
}

const fold = (name: string) => name.trim().toLocaleLowerCase("en-US");

/** The one item with that id or, if none has it, that name. */
export function pick<T extends Named>(
  items: readonly T[],
  wanted: string,
  kind: Kind,
): T {
  const byId = items.find((item) => item.id === wanted);
  if (byId !== undefined) return byId;
  const [match, another] = items.filter(
    (item) => fold(item.name) === fold(wanted),
  );
  if (match === undefined) {
    throw new ToolFailure(
      "not-found",
      `The budget has no ${kind} with that id or name. ${LISTED_BY[kind]} lists them.`,
    );
  }
  if (another !== undefined) {
    throw new ToolFailure(
      "ambiguous",
      `More than one ${kind} has that name. Use its id, from ${LISTED_BY[kind]}.`,
    );
  }
  return match;
}

export const namedSchema = z.strictObject({ id: z.string(), name: z.string() });

/**
 * Whether an item's name is another's too, as `pick` compares them: then
 * the name alone doesn't say which one it is, nor find it again.
 */
export function sharesName(
  items: readonly Named[],
): (item: Named | null) => boolean {
  const counts = new Map<string, number>();
  for (const { name } of items) {
    counts.set(fold(name), (counts.get(fold(name)) ?? 0) + 1);
  }
  return (item) => item !== null && (counts.get(fold(item.name)) ?? 0) > 1;
}

/** Looks an id up; one the budget doesn't list any more is null. */
export function namer(
  items: readonly Named[],
): (id: string | null) => Named | null {
  const names = new Map(items.map(({ id, name }) => [id, name]));
  return (id) => {
    const name = id === null ? undefined : names.get(id);
    return id === null || name === undefined ? null : { id, name };
  };
}
