// Pages of a long list. The largest page a tool allows stays under
// 50,000 characters of JSON, past which Claude Code saves an answer to a
// file instead of giving it to the model (its docs, "MCP output limits
// and warnings"), and by default it takes at most 25,000 tokens; the
// size is tested (test/e2e/tools-user-e.test.ts).
// Every call reads the budget afresh, so a page
// is cut from the list as it is then: totals always cover every match.

import * as z from "zod";

export function pageInput(defaultLimit: number, maxLimit: number) {
  return {
    limit: z
      .int()
      .min(1)
      .max(maxLimit)
      .default(defaultLimit)
      .describe("How many to list at most."),
    offset: z
      .int()
      .min(0)
      .default(0)
      .describe("How many to skip: the last answer's `nextOffset`."),
  };
}

export const nextOffsetSchema = z
  .int()
  .nullable()
  .describe("The `offset` that lists the next ones, or null at the end.");

export function pageOf<T>(
  items: readonly T[],
  { limit, offset }: { readonly limit: number; readonly offset: number },
): { readonly items: readonly T[]; readonly nextOffset: number | null } {
  const end = offset + limit;
  return {
    items: items.slice(offset, end),
    nextOffset: end < items.length ? end : null,
  };
}
