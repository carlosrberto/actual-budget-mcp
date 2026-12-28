// A schedule as every tool answers it: who, how much, when, and where it
// stands. `list_schedules` adds the days it falls on.

import * as z from "zod";
import type {
  Account,
  BudgetFormat,
  Payee,
  Schedule,
} from "../actual/index.js";
import {
  SCHEDULE_STATUSES,
  type Standing,
  standingOf,
} from "../actual/schedule-status.js";
import { money, moneySchema } from "./money.js";
import { namedSchema, namer } from "./named.js";

/** How a schedule repeats: answered so, and taken so by what changes one. */
export const repeatsSchema = z.strictObject({
  frequency: z.enum(["daily", "weekly", "monthly", "yearly"]),
  interval: z.int().default(1).describe("Every this many of them."),
  on: z
    .array(z.strictObject({ day: z.string(), nth: z.int() }))
    .default([])
    .describe(
      "Chosen days of a monthly one: `day` with nth 15 is the 15th, `FR` with nth 2 the second Friday; nth -1 is the last. Empty: the start's own day.",
    ),
  start: z.string(),
  endDate: z.string().nullable().default(null),
  endsAfter: z.int().nullable().default(null).describe("Occurrences in all."),
  weekends: z.enum(["kept", "moved-before", "moved-after"]).default("kept"),
});

export const scheduleLineOutput = {
  id: z.string(),
  name: z.string().nullable(),
  status: z
    .enum(SCHEDULE_STATUSES)
    .describe(
      "As Actual shows it: `due` is today, `missed` is past and unpaid, `upcoming` is soon, `scheduled` is later, `paid` means its next payment is made already.",
    ),
  nextDate: z.string().nullable(),
  payee: namedSchema.nullable(),
  account: namedSchema.nullable(),
  transferTo: namedSchema
    .optional()
    .describe("Only when it is a transfer: the other account."),
  amount: z
    .strictObject({
      kind: z.enum(["exact", "approximate", "range"]),
      expected: moneySchema.describe(
        "Negative is money out. The middle of a range, as Actual uses it.",
      ),
      from: moneySchema.optional(),
      to: moneySchema.optional(),
    })
    .nullable(),
  repeats: repeatsSchema.nullable().describe("Null for a payment made once."),
  postsAutomatically: z
    .boolean()
    .describe(
      "Whether Actual adds the transaction by itself on the day. Reading here never does.",
    ),
};

export const scheduleLineSchema = z.strictObject(scheduleLineOutput);

export type ScheduleLine = z.infer<typeof scheduleLineSchema>;

/** What a schedule's ids are named from, and its amount written with. */
export interface SchedulesBudget {
  readonly accounts: readonly Account[];
  readonly payees: readonly Payee[];
  readonly format: BudgetFormat;
}

/** The middle of what it expects, as Actual counts a range; 0 for none. */
export const expectedOf = ({ amount }: Schedule): number =>
  amount === null ? 0 : Math.round((amount.from + amount.to) / 2);

/** The other account, when a schedule's payee stands for one. */
export function transfersOf(payees: readonly Payee[]) {
  const accounts = new Map(
    payees.map((payee) => [payee.id, payee.transferAccountId]),
  );
  return ({ payeeId }: Schedule): string | null =>
    payeeId === null ? null : (accounts.get(payeeId) ?? null);
}

function amountOf(
  schedule: Schedule,
  format: BudgetFormat,
): ScheduleLine["amount"] {
  const { amount } = schedule;
  if (amount === null) return null;
  return {
    kind: amount.kind,
    expected: money(expectedOf(schedule), format),
    ...(amount.kind === "range"
      ? { from: money(amount.from, format), to: money(amount.to, format) }
      : {}),
  };
}

/** Describes a budget's schedules, one at a time, as they stand `today`. */
export function scheduleDescriber(
  { accounts, payees, format }: SchedulesBudget,
  today: string,
): (schedule: Schedule, standing?: Standing) => ScheduleLine {
  const accountOf = namer(accounts);
  const payeeOf = namer(payees);
  const transferOf = transfersOf(payees);
  return (schedule, standing = standingOf(schedule, today)) => {
    const other = accountOf(transferOf(schedule));
    const { recurrence } = schedule;
    return {
      id: schedule.id,
      name: schedule.name,
      status: standing.status,
      nextDate: standing.nextDate,
      payee: payeeOf(schedule.payeeId),
      account: accountOf(schedule.accountId),
      ...(other === null ? {} : { transferTo: other }),
      amount: amountOf(schedule, format),
      repeats:
        recurrence === null
          ? null
          : { ...recurrence, on: recurrence.on.map((day) => ({ ...day })) },
      postsAutomatically: schedule.postsAutomatically,
    };
  };
}
