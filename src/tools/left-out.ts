// What an answer doesn't list or count, said the same way by every tool.

import * as z from "zod";
import { moneySchema } from "./money.js";

export const leftOutSchema = z
  .array(
    z.strictObject({
      what: z.string(),
      count: z.int(),
      amount: moneySchema
        .optional()
        .describe("What they add up to, when that is known."),
      why: z.string(),
    }),
  )
  .describe("What this answer leaves out, and why. Empty if nothing.");

export type LeftOut = z.infer<typeof leftOutSchema>;

/** The entries that left something out. */
export function leftOutOf(entries: LeftOut): LeftOut {
  return entries.filter((entry) => entry.count > 0);
}
