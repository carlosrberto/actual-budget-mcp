// update_schedule: changes how much a schedule expects, when it falls, or
// both (decision 0040). The call says what both are now, and the adapter
// refuses it if they aren't by then.

import * as z from "zod";
import type { ScheduleUpdate } from "../actual/index.js";
import { defineChange, ON_YES } from "./define-change.js";
import { currencyOf, currencySchema } from "./money.js";
import {
  amountAsked,
  amountInput,
  datesAsked,
  datesInput,
  pickSchedule,
  scheduleInput,
} from "./schedule-input.js";
import { scheduleDescriber, scheduleLineSchema } from "./schedule-line.js";
import { ToolFailure } from "./types.js";

const input = z.strictObject({
  schedule: scheduleInput,
  current: z
    .strictObject({
      amount: amountInput.nullable(),
      dates: datesInput,
    })
    .describe(
      "What it has now, both of them, copied from list_schedules: `amount` null if it has none; `dates` is `repeats`, or `once` with its `nextDate` when `repeats` is null. If it has others, nothing is changed.",
    ),
  changes: z
    .strictObject({
      amount: amountInput.optional(),
      dates: datesInput.optional(),
    })
    .describe(
      "Only what should change. New dates replace the whole repetition: say all of it.",
    ),
});

const output = z.strictObject({
  currency: currencySchema,
  changed: z
    .boolean()
    .describe("False when it was so already: nothing was changed."),
  previous: scheduleLineSchema.describe(
    "As it was before this call: what it takes to undo it, but for a skipped day.",
  ),
  schedule: scheduleLineSchema.describe("As it is in Actual now."),
});

export const updateSchedule = defineChange({
  name: "update_schedule",
  title: "Change a schedule's amount or dates",
  description: `Changes how much a schedule expects, when it falls, or both, from now on, and answers with it before and after. Use it when a bill costs more or less, or comes on another day. ${ON_YES} Payments already made stay as they are. New dates also make Actual work out its next date again, from today: if the coming day was already paid early or skipped, start them after it, or it is due again. To skip one day only, use update_schedule_next_date. No tool deletes a schedule: the person does that in Actual.`,
  input,
  output,
  destructive: true,
  idempotent: true,
  repeat: { by: "expected-state", states: ["schedule", "current"] },
  run: async ({ schedule: wanted, current, changes }, { budget, today }) => {
    if (changes.amount === undefined && changes.dates === undefined) {
      throw new ToolFailure(
        "invalid-request",
        "Say what to change in `changes`: `amount`, `dates` or both.",
      );
    }
    return budget.edit(async (open) => {
      const now = today();
      const accounts = await open.accounts();
      const payees = await open.payees();
      const format = await open.format();
      const schedules = await open.schedules(now);
      const update: ScheduleUpdate = {
        scheduleId: pickSchedule(schedules, wanted).id,
        current: {
          amount:
            current.amount === null
              ? null
              : amountAsked(current.amount, format),
          dates: datesAsked(current.dates),
        },
        to: {
          ...(changes.amount === undefined
            ? {}
            : { amount: amountAsked(changes.amount, format) }),
          ...(changes.dates === undefined
            ? {}
            : { dates: datesAsked(changes.dates) }),
        },
      };
      // Nothing is read after the change: a failure then would look like
      // one of the change.
      const { changed, previous, schedule } = await open.updateSchedule(update);
      const describe = scheduleDescriber({ accounts, payees, format }, now);
      return {
        currency: currencyOf(format),
        changed,
        previous: describe(previous),
        schedule: describe(schedule),
      };
    });
  },
});
