// update_schedule_next_date: skips the next day of a schedule that repeats
// (decision 0040). The call names the day, so a repeat never skips another.

import * as z from "zod";
import { defineChange, ON_YES } from "./define-change.js";
import { currencyOf, currencySchema } from "./money.js";
import { daySchema } from "./periods.js";
import { pickSchedule, scheduleInput } from "./schedule-input.js";
import { scheduleDescriber, scheduleLineSchema } from "./schedule-line.js";

const input = z.strictObject({
  schedule: scheduleInput,
  skipDate: daySchema.describe(
    "The day to skip, YYYY-MM-DD: its `nextDate`, as list_schedules gives it. If that is another day by now, nothing is changed.",
  ),
});

const output = z.strictObject({
  currency: currencySchema,
  changed: z
    .boolean()
    .describe(
      "False when its next date was after that day already, as after a first call: nothing was changed.",
    ),
  schedule: scheduleLineSchema.describe(
    "As it is in Actual now: `nextDate` is the day after the one skipped.",
  ),
});

export const updateScheduleNextDate = defineChange({
  name: "update_schedule_next_date",
  title: "Skip a schedule's next payment",
  description: `Skips the next day of a schedule that repeats: its next date becomes the one after, and nothing is added to an account. ${ON_YES} Only the next day can be skipped, one per call, and these tools can't undo it. If it was paid and isn't in the account yet, use create_schedule_payment; to change its days from now on, update_schedule.`,
  input,
  output,
  destructive: true,
  idempotent: true,
  repeat: { by: "expected-state", states: ["schedule", "skipDate"] },
  run: (asked, { budget, today }) =>
    budget.edit(async (open) => {
      const now = today();
      const accounts = await open.accounts();
      const payees = await open.payees();
      const format = await open.format();
      const schedules = await open.schedules(now);
      // Nothing is read after the change: a failure then would look like
      // one of the change.
      const { changed, schedule } = await open.skipSchedule({
        scheduleId: pickSchedule(schedules, asked.schedule).id,
        day: asked.skipDate,
      });
      return {
        currency: currencyOf(format),
        changed,
        schedule: scheduleDescriber(
          { accounts, payees, format },
          now,
        )(schedule),
      };
    }),
});
