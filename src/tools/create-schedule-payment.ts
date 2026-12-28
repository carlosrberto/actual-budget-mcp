// create_schedule_payment: adds the transaction that pays a schedule's next
// day, linked to it (decision 0040). That the day can be paid is the
// adapter's to check, on the copy the change is made in; here are what the
// arguments mean, and what looks like a mistake:
//
// - an amount that the schedule only says about how much: nobody paid the
//   middle of a range, so it must be said;
// - a payment with the same amount within a week, which a bank import may have
//   brought under another payee;
// - an early payment that was linked to the schedule, which goes on expecting
//   the day (early-payment.ts).

import * as z from "zod";
import { addDays } from "../actual/days.js";
import type {
  BudgetFormat,
  Schedule,
  SchedulePayment,
  Transaction,
} from "../actual/index.js";
import { STANDING_DAYS, standingOf } from "../actual/schedule-status.js";
import { defineChange, ON_YES } from "./define-change.js";
import { earlyPaymentOf, NEAR_DAYS } from "./early-payment.js";
import { currencyOf, currencySchema, signedCents } from "./money.js";
import { namedInput, pick } from "./named.js";
import { idFor, requestKeyInput } from "./request-key.js";
import {
  applyRulesInput,
  rulesApplied,
  rulesAppliedOutput,
} from "./rules-applied.js";
import {
  pickSchedule,
  scheduledAmountInput,
  scheduleInput,
} from "./schedule-input.js";
import { scheduleDescriber, scheduleLineSchema } from "./schedule-line.js";
import {
  allowDuplicateInput,
  checkDay,
  dayInput,
  notesInput,
} from "./transaction-input.js";
import { describer, transactionSchema } from "./transaction-row.js";
import { ToolFailure } from "./types.js";

const input = z.strictObject({
  schedule: scheduleInput,
  dueDate: dayInput.describe(
    "The day it pays, YYYY-MM-DD: the schedule's `nextDate`, as list_schedules gives it. If that is another day by now, nothing is added.",
  ),
  date: dayInput.describe("The day it was paid, YYYY-MM-DD: not after today."),
  amount: scheduledAmountInput
    .optional()
    .describe(
      "What was paid, as text in the budget's currency, negative for money out: \"-12.50\". Left out, the schedule's own, only when its `kind` is `exact`.",
    ),
  category: namedInput("category")
    .optional()
    .describe(
      "The category's id or exact name (list_categories). Left out, the person's rules may fill it in.",
    ),
  notes: notesInput.optional(),
  cleared: z
    .boolean()
    .default(false)
    .describe("Whether the bank has it already."),
  applyRules: applyRulesInput,
  requestKey: requestKeyInput.describe(
    "A new unique text for each payment to add, such as a UUID. Repeating the same call with the same key never adds a second one. Each `dueDate` needs a new key: with a key used for another one, nothing is added, and the answer is the first payment, with `created` false.",
  ),
  allowDuplicate: allowDuplicateInput,
});

const output = z.strictObject({
  currency: currencySchema,
  created: z
    .boolean()
    .describe(
      "False when this request key had added it already: nothing was added now.",
    ),
  transaction: transactionSchema.describe(
    "The payment on the schedule's account, as it is in Actual now.",
  ),
  otherSide: transactionSchema
    .optional()
    .describe("Only for a scheduled transfer: the side in the other account."),
  schedule: scheduleLineSchema.describe(
    "As it is in Actual now. `nextDate` is what it expects next.",
  ),
  ...rulesAppliedOutput,
});

/** What was paid: as said, or the schedule's own when it is exact. */
function amountPaid(
  { amount: said }: Pick<z.output<typeof input>, "amount">,
  { amount }: Schedule,
  format: BudgetFormat,
): number {
  if (said !== undefined) return signedCents(said, format);
  if (amount?.kind === "exact") return amount.from;
  throw new ToolFailure(
    "invalid-request",
    "The schedule only says about how much, or nothing: say what was paid, in `amount`.",
  );
}

const ANOTHER =
  "Only if they say that this is another one, repeat with `allowDuplicate`.";

/** Refuses one that is there already, whatever its payee. */
function checkDuplicate(
  { id, date, dueDate, amount }: SchedulePayment,
  planned: Schedule,
  rows: readonly Transaction[],
  today: string,
): void {
  // A repeat: the adapter answers it with the first one.
  if (rows.some((row) => row.id === id)) return;
  // One linked to a schedule paid a day of that one.
  const there = rows.find(
    (row) =>
      row.amount === amount &&
      row.schedule === null &&
      row.date >= addDays(date, -NEAR_DAYS) &&
      row.date <= addDays(date, NEAR_DAYS),
  );
  if (there !== undefined) {
    throw new ToolFailure(
      "possible-duplicate",
      `The account has a transaction of that amount within ${NEAR_DAYS} days, linked to no schedule, with the id ${there.id}: nothing was added. Find it with search_transactions and show it to the person. If it is this payment, link it with update_transaction_schedule. ${ANOTHER}`,
    );
  }
  // Another day than the next, or one that is paid, is the adapter's to refuse.
  const { status, nextDate } = standingOf(planned, today);
  if (nextDate !== dueDate || status === "paid" || status === "completed") {
    return;
  }
  const early = earlyPaymentOf(planned, { dueDate, amount }, rows);
  if (early === undefined) return;
  const over =
    planned.recurrence === null
      ? "the schedule is paid, and they can complete it in Actual"
      : "skip that day with update_schedule_next_date instead";
  throw new ToolFailure(
    "possible-duplicate",
    `The account has a payment of ${early.date} that is linked to this schedule already, with the id ${early.id}, and may be that day's, paid early: nothing was added. Find it with search_transactions and show it to the person. If it is this payment, ${over}. ${ANOTHER}`,
  );
}

export const createSchedulePayment = defineChange({
  name: "create_schedule_payment",
  title: "Record a scheduled payment",
  description: `Adds the transaction that pays a schedule's next day, with its payee and account, linked to it: both sides of a scheduled transfer. Use it when the person paid something that list_schedules expects, early or late. ${ON_YES} Look with search_transactions first: if the payment is in the account already, link it with update_transaction_schedule instead.`,
  input,
  output,
  destructive: false,
  // The request key makes a repeat find the first.
  idempotent: true,
  repeat: { by: "request-key", key: ({ requestKey }) => requestKey },
  run: async (asked, { budget, today }) => {
    const now = today();
    checkDay(asked.date, now);
    // The person's day may be a day ahead of the server's.
    if (asked.date > addDays(now, 1)) {
      throw new ToolFailure(
        "invalid-request",
        "`date` is the day it was paid, and that one is still to come.",
      );
    }
    return budget.edit(async (open) => {
      const accounts = await open.accounts();
      const groups = await open.categoryGroups();
      const payees = await open.payees();
      const format = await open.format();
      const schedules = await open.schedules(addDays(now, STANDING_DAYS));
      const planned = pickSchedule(schedules, asked.schedule);
      const { date, requestKey } = asked;
      const wanted: SchedulePayment = {
        id: idFor("create_schedule_payment", requestKey),
        otherId: idFor("create_schedule_payment other side", requestKey),
        scheduleId: planned.id,
        dueDate: asked.dueDate,
        date,
        amount: amountPaid(asked, planned, format),
        categoryId:
          asked.category === undefined
            ? null
            : pick(
                groups.flatMap((group) => group.categories),
                asked.category,
                "category",
              ).id,
        notes: asked.notes ?? null,
        cleared: asked.cleared,
        ...(asked.applyRules ? { fillFromRules: true as const } : {}),
      };
      if (!asked.allowDuplicate && planned.accountId !== null) {
        const [first = date] = [date, asked.dueDate].sort();
        checkDuplicate(
          wanted,
          planned,
          await open.transactions({
            start: addDays(first, -NEAR_DAYS),
            end: addDays(date, NEAR_DAYS),
            accountId: planned.accountId,
            whole: true,
          }),
          now,
        );
      }
      // Nothing is read after the change: a failure then would look like
      // one of the change.
      const paid = await open.paySchedule(wanted);
      const describe = describer({ accounts, groups, payees, format });
      const describeSchedule = scheduleDescriber(
        { accounts, payees, format },
        now,
      );
      return {
        currency: currencyOf(format),
        created: paid.changed,
        transaction: describe(paid.transaction),
        ...(paid.other === null ? {} : { otherSide: describe(paid.other) }),
        schedule: describeSchedule(paid.schedule),
        ...rulesApplied(paid.rules),
      };
    });
  },
});
