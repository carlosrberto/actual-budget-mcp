// What the tools that change schedules take, and what those arguments mean:
// which schedule, how much it expects and when it falls. The amount and the
// dates have the shape that list_schedules answers, so what is read can be
// said back.

import * as z from "zod";
import { addDays } from "../actual/days.js";
import type {
  BudgetFormat,
  Schedule,
  ScheduleAmount,
  ScheduleDates,
} from "../actual/index.js";
import { signedCents, signedInput } from "./money.js";
import { namedInput, pick } from "./named.js";
import { daySchema } from "./periods.js";
import { repeatsSchema } from "./schedule-line.js";
import { ToolFailure } from "./types.js";

/** Read this far, so a schedule paid long ago still finds its next date. */
const READ_DAYS = 366;

export const readThrough = (today: string) => addDays(today, READ_DAYS);

export const scheduleInput = namedInput("schedule").describe(
  "The schedule's id, or its exact name (list_schedules).",
);

/** The one schedule with that id or name; one without a name has its id alone. */
export function pickSchedule(
  schedules: readonly Schedule[],
  wanted: string,
): Schedule {
  const named = schedules.map((schedule) => ({
    id: schedule.id,
    name: schedule.name ?? schedule.id,
    schedule,
  }));
  return pick(named, wanted, "schedule").schedule;
}

export const scheduledAmountInput = signedInput(
  'Write the amount as digits, with a point before any decimals, and a minus for money out: "-12.50".',
);

export const amountInput = z
  .union([
    z.strictObject({
      kind: z.enum(["exact", "approximate"]),
      amount: scheduledAmountInput,
    }),
    z.strictObject({
      kind: z.literal("range"),
      from: scheduledAmountInput,
      to: scheduledAmountInput,
    }),
  ])
  .describe(
    'How much it expects, as text in the budget\'s currency, not in cents, negative for money out: {"kind":"exact","amount":"-12.50"}, `approximate` when it varies a little, or {"kind":"range","from":"-60","to":"-40"}.',
  );

export const datesInput = z
  .union([
    z.strictObject({ once: daySchema }),
    z.strictObject({ repeats: repeatsSchema }),
  ])
  .describe(
    'When it falls: {"once":"2027-01-15"}, or {"repeats":{…}} as in `repeats` of list_schedules: {"repeats":{"frequency":"monthly","start":"2027-01-15"}}.',
  );

export function amountAsked(
  asked: z.output<typeof amountInput>,
  format: BudgetFormat,
): ScheduleAmount {
  if (asked.kind !== "range") {
    const cents = signedCents(asked.amount, format);
    return { kind: asked.kind, from: cents, to: cents };
  }
  // Of -40 and -60 either may be said first.
  const [from = 0, to = 0] = [asked.from, asked.to]
    .map((amount) => signedCents(amount, format))
    .sort((a, b) => a - b);
  if (from === to) {
    throw new ToolFailure(
      "invalid-request",
      "A range has two different amounts: for one amount, use `exact`.",
    );
  }
  return { kind: "range", from, to };
}

export const datesAsked = (asked: z.output<typeof datesInput>): ScheduleDates =>
  asked;
