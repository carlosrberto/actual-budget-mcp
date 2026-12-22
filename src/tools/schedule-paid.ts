// What an answer says of the schedule that something added pays: linked to
// it, so that Actual doesn't take the payment for missing and add it again
// (decision 0030).

import * as z from "zod";
import type { Linked } from "../actual/index.js";

export const schedulePaidOutput = {
  schedule: z
    .strictObject({ id: z.string(), name: z.string().nullable() })
    .nullable()
    .describe(
      "The schedule it is linked to, by the person's rules in Actual, as its payment. Null when it pays none.",
    ),
  scheduleNotChecked: z
    .literal(true)
    .optional()
    .describe(
      "Only when no schedule could be looked for: one of the person's rules may make a payee, splits the transaction, or failed. If a schedule expects this payment, tell the person to link it in Actual, or it may be added again.",
    ),
};

export function schedulePaid({ schedule, scheduleNotChecked }: Linked) {
  return {
    schedule,
    ...(scheduleNotChecked === null
      ? {}
      : { scheduleNotChecked: true as const }),
  };
}
