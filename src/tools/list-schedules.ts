// list_schedules: the scheduled payments, where each stands today, and
// what they add up to over the days ahead. A schedule is only a plan:
// nothing here is in a balance until Actual or the person posts it.

import * as z from "zod";
import { addDays } from "../actual/days.js";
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
import { defineTool, READS_ONLY } from "./define-tool.js";
import { leftOutOf, leftOutSchema } from "./left-out.js";
import { currencyOf, currencySchema, money, moneySchema } from "./money.js";
import { namedSchema, namer } from "./named.js";

/** The most days listed per schedule, each way; the counts cover all. */
const MAX_DATES = 31;

const input = z.strictObject({
  days: z
    .int()
    .min(1)
    .max(366)
    .default(30)
    .describe("How many days ahead to look for payments, today included."),
  includeCompleted: z
    .boolean()
    .default(false)
    .describe("Also list schedules that are over."),
});

const datesSchema = z.strictObject({
  count: z.int(),
  dates: z.array(z.string()).describe(`At most ${MAX_DATES} of them.`),
});

const output = z.strictObject({
  currency: currencySchema,
  today: z.string(),
  through: z.string().describe("The last day looked at."),
  schedules: z
    .array(
      z.strictObject({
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
        repeats: z
          .strictObject({
            frequency: z.enum(["daily", "weekly", "monthly", "yearly"]),
            interval: z.int().describe("Every this many of them."),
            on: z
              .array(z.strictObject({ day: z.string(), nth: z.int() }))
              .describe(
                "Chosen days of a monthly one: `day` with nth 15 is the 15th, `FR` with nth 2 the second Friday; nth -1 is the last. Empty: the start's own day.",
              ),
            start: z.string(),
            endDate: z.string().nullable(),
            endsAfter: z.int().nullable().describe("Occurrences in all."),
            weekends: z.enum(["kept", "moved-before", "moved-after"]),
          })
          .nullable()
          .describe("Null for a payment made once."),
        postsAutomatically: z
          .boolean()
          .describe(
            "Whether Actual adds the transaction by itself on the day. Reading here never does.",
          ),
        ahead: datesSchema.describe("Unpaid ones from today to `through`."),
        missed: datesSchema.describe("Unpaid ones before today, latest last."),
      }),
    )
    .describe("Soonest first."),
  totals: z
    .strictObject({ toPay: moneySchema, toReceive: moneySchema })
    .describe(
      "Every unpaid payment from today to `through`, at its expected amount. What is not in them is in `leftOut`.",
    ),
  leftOut: leftOutSchema,
});

export type ListSchedulesOutput = z.infer<typeof output>;

/** What the adapter read, for one answer. */
export interface ScheduledBudget {
  readonly schedules: readonly Schedule[];
  readonly accounts: readonly Account[];
  readonly payees: readonly Payee[];
  readonly format: BudgetFormat;
}

interface Line extends Standing {
  readonly schedule: Schedule;
  readonly ahead: readonly string[];
  readonly missed: readonly string[];
  readonly expected: number;
  /** Why it is in no total; null when it is. */
  readonly apart: "transfer" | "closed account" | "no amount" | null;
  readonly transferAccountId: string | null;
}

/** The answer, from what the adapter read. */
export function describeSchedules(
  { schedules, accounts, payees, format }: ScheduledBudget,
  { today, days }: { readonly today: string; readonly days: number },
  includeCompleted: boolean,
): ListSchedulesOutput {
  const through = addDays(today, days - 1);
  const accountOf = namer(accounts);
  const payeeOf = namer(payees);
  const transfersTo = new Map(
    payees.map((payee) => [payee.id, payee.transferAccountId]),
  );
  const closed = new Set(
    accounts.filter((account) => account.closed).map(({ id }) => id),
  );
  const apartOf = (
    { amount, accountId }: Schedule,
    transferAccountId: string | null,
  ): Line["apart"] => {
    if (accountId !== null && closed.has(accountId)) return "closed account";
    if (transferAccountId !== null) return "transfer";
    return amount === null ? "no amount" : null;
  };
  const lines = schedules
    .map((schedule): Line => {
      const standing = standingOf(schedule, today);
      const { amount, payeeId } = schedule;
      const transferAccountId =
        payeeId === null ? null : (transfersTo.get(payeeId) ?? null);
      return {
        ...standing,
        schedule,
        ahead: standing.unpaid.filter((d) => d >= today && d <= through),
        missed: standing.unpaid.filter((day) => day < today),
        expected:
          amount === null ? 0 : Math.round((amount.from + amount.to) / 2),
        apart: apartOf(schedule, transferAccountId),
        transferAccountId,
      };
    })
    .sort(
      (a, b) =>
        (a.nextDate ?? "9999").localeCompare(b.nextDate ?? "9999") ||
        a.schedule.id.localeCompare(b.schedule.id),
    );
  const listed = lines.filter(
    ({ status }) => includeCompleted || status !== "completed",
  );
  const add = (of: readonly Line[], when: "ahead" | "missed") => ({
    count: of.reduce((sum, line) => sum + line[when].length, 0),
    amount: money(
      of.reduce((sum, line) => sum + line.expected * line[when].length, 0),
      format,
    ),
  });
  const payments = lines.filter((line) => line.apart === null);
  const apart = (why: Line["apart"]) =>
    lines.filter((line) => line.apart === why);
  const posting = (automatic: boolean) =>
    payments.filter((line) => line.schedule.postsAutomatically === automatic);

  return {
    currency: currencyOf(format),
    today,
    through,
    schedules: listed.map((line) => {
      const { schedule } = line;
      const other = accountOf(line.transferAccountId);
      return {
        id: schedule.id,
        name: schedule.name,
        status: line.status,
        nextDate: line.nextDate,
        payee: payeeOf(schedule.payeeId),
        account: accountOf(schedule.accountId),
        ...(other === null ? {} : { transferTo: other }),
        amount: amountOf(line, format),
        repeats:
          schedule.recurrence === null
            ? null
            : {
                ...schedule.recurrence,
                on: schedule.recurrence.on.map((day) => ({ ...day })),
              },
        postsAutomatically: schedule.postsAutomatically,
        ahead: {
          count: line.ahead.length,
          dates: line.ahead.slice(0, MAX_DATES),
        },
        missed: {
          count: line.missed.length,
          dates: line.missed.slice(-MAX_DATES),
        },
      };
    }),
    totals: {
      toPay: add(
        payments.filter((line) => line.expected < 0),
        "ahead",
      ).amount,
      toReceive: add(
        payments.filter((line) => line.expected > 0),
        "ahead",
      ).amount,
    },
    leftOut: leftOutOf([
      {
        what: "completed schedules",
        count: lines.length - listed.length,
        why: "They are over. Call again with includeCompleted: true to list them.",
      },
      {
        what: "missed payments",
        ...add(posting(false), "missed"),
        why: "Due before today with no transaction linked, so not in the totals. They may have been paid without being linked to the schedule in Actual.",
      },
      {
        what: "missed payments that post by themselves",
        ...add(posting(true), "missed"),
        why: "Due before today and not posted yet, so not in the totals. Actual adds them the next time its app syncs.",
      },
      {
        what: "scheduled transfers",
        ...add(apart("transfer"), "ahead"),
        why: "Between the person's own accounts, so not in the totals.",
      },
      {
        what: "payments with no amount",
        count: add(apart("no amount"), "ahead").count,
        why: "Their schedule doesn't say how much, so the totals can't count them.",
      },
      {
        what: "schedules of closed accounts",
        count: apart("closed account").filter(
          ({ status }) => status !== "completed",
        ).length,
        why: "Actual doesn't act on a schedule whose account is closed, so not in the totals.",
      },
      {
        what: "schedules whose repetition can't be read",
        count: lines.filter(
          ({ schedule, status }) =>
            !schedule.expanded && status !== "completed",
        ).length,
        why: "Actual refuses how they are set to repeat, so only their next date is counted.",
      },
    ]),
  };
}

function amountOf(
  { schedule: { amount }, expected }: Line,
  format: BudgetFormat,
): ListSchedulesOutput["schedules"][number]["amount"] {
  if (amount === null) return null;
  return {
    kind: amount.kind,
    expected: money(expected, format),
    ...(amount.kind === "range"
      ? { from: money(amount.from, format), to: money(amount.to, format) }
      : {}),
  };
}

/** Read this far, so a schedule paid long ago still finds its next date. */
const READ_DAYS = 366;

export const listSchedules = defineTool({
  name: "list_schedules",
  title: "List scheduled payments",
  description:
    "Lists the budget's scheduled payments and income: who, how much, how often, the next date, and where each stands (due, upcoming, missed, paid), with the days each falls on and the totals to pay and to receive over the next 30 days, or as many as asked. Scheduled payments are not in any balance until they are posted; this never posts one.",
  input,
  output,
  hints: READS_ONLY,
  run: ({ days, includeCompleted }, { budget, today }) => {
    const now = today();
    return budget.read(async (reader) =>
      describeSchedules(
        {
          schedules: await reader.schedules(addDays(now, READ_DAYS)),
          accounts: await reader.accounts(),
          payees: await reader.payees(),
          format: await reader.format(),
        },
        { today: now, days },
        includeCompleted,
      ),
    );
  },
});
