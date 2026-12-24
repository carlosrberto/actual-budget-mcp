// Checks of plain data that came from another process, before it is used
// as what it says it is. No library, and nothing about Actual.

/** What didn't parse: whoever sent it is not answered. */
export const MALFORMED = Symbol("malformed");

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export const isTextOrNull = (value: unknown): value is string | null =>
  value === null || typeof value === "string";
