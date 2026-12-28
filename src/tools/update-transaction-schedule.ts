// update_transaction_schedule: links a transaction that is there to the
// schedule it paid, or unlinks it (decision 0040). The call says which one it
// replaces, as update_transaction_category does.

import * as z from "zod";
import { defineChange } from "./define-change.js";
import { currencyOf, currencySchema } from "./money.js";
import { pickSchedule, readThrough, scheduleInput } from "./schedule-input.js";
import { scheduleDescriber, scheduleLineSchema } from "./schedule-line.js";
import { describer, transactionSchema } from "./transaction-row.js";

const input = z.strictObject({
  transactionId: z
    .string()
    .min(1)
    .max(100)
    .describe(
      "The transaction's `id`, from search_transactions; for a split, `split.id`; for a transfer, either side's.",
    ),
  schedule: scheduleInput
    .nullable()
    .describe(
      "The schedule it paid: its id or exact name (list_schedules), or null for none.",
    ),
  currentSchedule: scheduleInput
    .nullable()
    .describe(
      "The schedule it is linked to now, as search_transactions gives it, or null if none. If it is another, nothing is changed.",
    ),
});

const output = z.strictObject({
  currency: currencySchema,
  changed: z
    .boolean()
    .describe("False when it was so already: nothing was changed."),
  previousSchedule: z
    .strictObject({ id: z.string(), name: z.string().nullable() })
    .nullable()
    .describe("The one it was linked to before this call."),
  transaction: transactionSchema.describe("As it is in Actual now."),
  schedule: scheduleLineSchema
    .nullable()
    .describe(
      "The schedule it is linked to now. If its payee, account or amount isn't the transaction's, tell the person.",
    ),
  paysNextDate: z
    .boolean()
    .nullable()
    .describe(
      "False: it is too early, or old, to count for `schedule.nextDate`, which Actual still expects. Only if the person says that it paid that day early, skip the day with update_schedule_next_date, or Actual may add it again. Null with no schedule, or one that is over.",
    ),
});

export const updateTransactionSchedule = defineChange({
  name: "update_transaction_schedule",
  title: "Link a transaction to its schedule",
  description:
    "Links one transaction of the person's budget to the schedule it paid, or unlinks it, and answers with both as they are now. Only when the person asks for it, and when the payment is in the account already: create_schedule_payment adds one that isn't. It changes nothing else of either.",
  input,
  output,
  destructive: true,
  idempotent: true,
  repeat: {
    by: "expected-state",
    states: ["transactionId", "currentSchedule"],
  },
  run: (asked, { budget, today }) =>
    budget.edit(async (open) => {
      const now = today();
      const accounts = await open.accounts();
      const groups = await open.categoryGroups();
      const payees = await open.payees();
      const format = await open.format();
      const schedules = await open.schedules(readThrough(now));
      const idOf = (wanted: string | null) =>
        wanted === null ? null : pickSchedule(schedules, wanted).id;
      const from = idOf(asked.currentSchedule);
      const to = idOf(asked.schedule);
      // Nothing is read after the change: a failure then would look like
      // one of the change.
      const linked = await open.setSchedule({
        transactionId: asked.transactionId,
        from,
        to,
      });
      const { changed, previous, schedule } = linked;
      return {
        currency: currencyOf(format),
        changed,
        previousSchedule: previous,
        transaction: describer({ accounts, groups, payees, format })(
          linked.transaction,
        ),
        schedule:
          schedule === null
            ? null
            : scheduleDescriber({ accounts, payees, format }, now)(schedule),
        paysNextDate: linked.paysNextDate,
      };
    }),
});
