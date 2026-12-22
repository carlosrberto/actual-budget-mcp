// The request key of a tool that adds something, and the ids made from
// it: a repeat of the call makes the same ones, and so finds what the
// first call added instead of adding it again.

import { createHash } from "node:crypto";
import * as z from "zod";

export const requestKeyInput = z
  .string()
  .min(8)
  .max(100)
  .describe(
    "A new unique text for each one to add, such as a UUID. Repeating the same call with the same key never adds a second one; the same key with anything else different is refused.",
  );

/**
 * A UUID (version 8) for what a request makes. `what` is this server's
 * own text, one line: the tool, and which of its rows.
 */
export function idFor(what: string, requestKey: string): string {
  const hex = createHash("sha256")
    .update(`${what}\n${requestKey}`)
    .digest("hex");
  const variant = ((Number.parseInt(hex.charAt(16), 16) & 3) | 8).toString(16);
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `8${hex.slice(13, 16)}`,
    `${variant}${hex.slice(17, 20)}`,
    hex.slice(20, 32),
  ].join("-");
}
