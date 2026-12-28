// create_schedule: creates a scheduled payment, income or transfer (decision
// 0040). What it must be to be stored is the adapter's to check
// (src/actual/schedule-rules.ts); here, what looks like a mistake.
//
// - One with the same payee, account and amount as another that isn't over is
//   more often the same one: refused until the call says it isn't.

import * as z from "zod";
import type { NewSchedule, Payee, Schedule } from "../actual/index.js";
import { defineChange } from "./define-change.js";
import { currencyOf, currencySchema } from "./money.js";
import { namedInput, pick } from "./named.js";
import { idFor, requestKeyInput } from "./request-key.js";
import {
  amountAsked,
  amountInput,
  datesAsked,
  datesInput,
  readThrough,
} from "./schedule-input.js";
import { scheduleDescriber, scheduleLineSchema } from "./schedule-line.js";
import {
  allowDuplicateInput,
  newPayeeInput,
  payeeInput,
  withMade,
} from "./transaction-input.js";
import { ToolFailure } from "./types.js";

const input = z.strictObject({
  name: z
    .string()
    .min(1)
    .max(100)
    .describe("Its name, which no other schedule has."),
  account: namedInput("account").describe(
    "The account it is paid from, or into: its id or exact name (list_accounts).",
  ),
  payee: payeeInput
    .optional()
    .describe(
      "An existing payee's id or exact name (list_payees). Give exactly one of `payee`, `newPayee` and `transferTo`.",
    ),
  newPayee: newPayeeInput.optional(),
  transferTo: namedInput("account")
    .optional()
    .describe(
      "Instead of a payee, for money moved between the person's own accounts: the other account.",
    ),
  amount: amountInput,
  dates: datesInput,
  postsAutomatically: z
    .boolean()
    .default(false)
    .describe(
      "True only if the person asks for it: Actual then adds each payment by itself on its day.",
    ),
  requestKey: requestKeyInput,
  allowDuplicate: allowDuplicateInput,
});

const output = z.strictObject({
  currency: currencySchema,
  created: z
    .boolean()
    .describe(
      "False when this request key had created it already: nothing was created now.",
    ),
  schedule: scheduleLineSchema.describe("As it is in Actual now."),
});

/** Who it pays: one that is there, one to make, or the other account. */
function payeeOf(
  asked: Pick<z.output<typeof input>, "payee" | "newPayee">,
  otherAccountId: string | null,
  payees: readonly Payee[],
): NewSchedule["payee"] {
  if (asked.newPayee !== undefined) return { newName: asked.newPayee.trim() };
  if (asked.payee !== undefined) {
    const payee = pick(payees, asked.payee, "payee");
    if (payee.transferAccountId === null) return { id: payee.id };
    throw new ToolFailure(
      "invalid-request",
      "That payee is one of the person's accounts: give it as `transferTo`.",
    );
  }
  const payee = payees.find((it) => it.transferAccountId === otherAccountId);
  if (otherAccountId === null || payee === undefined) {
    throw new ToolFailure("not-found", "That account has no payee for it.");
  }
  return { id: payee.id };
}

/** Refuses one that is there already, by all that is likely to be told of it. */
function checkDuplicate(
  asked: NewSchedule,
  schedules: readonly Schedule[],
): void {
  // A repeat: the adapter answers it with the first one.
  if (schedules.some(({ id }) => id === asked.id)) return;
  // A payee yet to be made has no schedule.
  if (!("id" in asked.payee)) return;
  const { id: payeeId } = asked.payee;
  const there = schedules.find(
    ({ completed, payeeId: payee, accountId, amount }) =>
      !completed &&
      payee === payeeId &&
      accountId === asked.accountId &&
      amount?.from === asked.amount.from &&
      amount.to === asked.amount.to,
  );
  if (there === undefined) return;
  throw new ToolFailure(
    "possible-duplicate",
    `There is a schedule with that payee, account and amount already, with the id ${there.id}: nothing was created. Show it to the person (list_schedules). Only if they say that this is another one, repeat with \`allowDuplicate\`.`,
  );
}

export const createSchedule = defineChange({
  name: "create_schedule",
  title: "Create a scheduled payment",
  description:
    "Creates a scheduled payment, income or transfer in the person's budget, once or repeating, and answers with it as saved. Only when the person asks for it. It is only a plan: nothing is added to an account now. To record a payment, use create_transaction, which links it to the schedule it fits.",
  input,
  output,
  destructive: false,
  // The request key makes a repeat find the first.
  idempotent: true,
  repeat: { by: "request-key", key: ({ requestKey }) => requestKey },
  run: async (asked, { budget, today }) => {
    const who = [asked.payee, asked.newPayee, asked.transferTo];
    if (who.filter((it) => it !== undefined).length !== 1) {
      throw new ToolFailure(
        "invalid-request",
        "Give exactly one of `payee`, `newPayee` and `transferTo`.",
      );
    }
    return budget.edit(async (open) => {
      const now = today();
      const accounts = await open.accounts();
      const payees = await open.payees();
      const format = await open.format();
      const otherAccountId =
        asked.transferTo === undefined
          ? null
          : pick(accounts, asked.transferTo, "account").id;
      const payee = payeeOf(asked, otherAccountId, payees);
      const wanted: NewSchedule = {
        id: idFor("create_schedule", asked.requestKey),
        name: asked.name.trim(),
        accountId: pick(accounts, asked.account, "account").id,
        payee,
        amount: amountAsked(asked.amount, format),
        dates: datesAsked(asked.dates),
        postsAutomatically: asked.postsAutomatically,
      };
      if (!asked.allowDuplicate) {
        checkDuplicate(wanted, await open.schedules(readThrough(now)));
      }
      // Nothing is read after the change: a failure then would look like
      // one of the change.
      const { changed, schedule } = await open.createSchedule(wanted);
      const describe = scheduleDescriber(
        {
          accounts,
          payees: withMade(payees, payee, schedule.payeeId),
          format,
        },
        now,
      );
      return {
        currency: currencyOf(format),
        created: changed,
        schedule: describe(schedule),
      };
    });
  },
});
