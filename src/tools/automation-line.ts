// What the tools about budget automations share: how a call says one, and
// how an answer shows a category's (decision 0046).

import * as z from "zod";
import { AUTOMATION_UNITS, isOver } from "../actual/automation-terms.js";
import type {
  Automation,
  AutomationTerms,
  BudgetFormat,
  CategoryAutomations,
  Schedule,
} from "../actual/index.js";
import { money, moneySchema, signedCents, signedInput } from "./money.js";
import { type Named, namedInput, namedSchema, namer } from "./named.js";
import { daySchema, monthSchema } from "./periods.js";
import { pickSchedule } from "./schedule-input.js";
import { type BudgetView, ToolFailure } from "./types.js";

const amountInput = signedInput(
  'Write the amount as digits, with a point before any decimals: "400.00".',
).describe(
  'More than 0, as text in the budget\'s currency, not in cents: "400.00".',
);

const REFILL_UNITS = ["month", "week"] as const;

/** The ones made here; the others are made in Actual. */
export const automationInput = z
  .union([
    z.strictObject({
      kind: z.literal("fixed-amount"),
      amount: amountInput,
      every: z.int().min(1).default(1),
      unit: z.enum(AUTOMATION_UNITS).default("month"),
      starting: daySchema.describe(
        "The day it counts from: with none said, the first day of the month it should start in.",
      ),
    }),
    z.strictObject({
      kind: z.literal("save-by-date"),
      amount: amountInput,
      month: monthSchema.describe("YYYY-MM: the month that has it all."),
      repeatsEveryMonths: z
        .int()
        .min(1)
        .optional()
        .describe("12 for every year. Left out, it is saved for once."),
    }),
    z.strictObject({
      kind: z.literal("cover-schedule"),
      schedule: namedInput("schedule"),
      whenDue: z
        .boolean()
        .default(false)
        .describe(
          "True to budget it all in the month it is due; otherwise it is saved up month by month. In a tracking budget only true is taken: Actual saves nothing up there.",
        ),
    }),
    z.strictObject({
      kind: z.literal("refill-up-to"),
      amount: amountInput,
      unit: z
        .enum(REFILL_UNITS)
        .default("month")
        .describe("`week`: the amount is for each week of the month."),
      starting: daySchema
        .optional()
        .describe(
          "Only for `week`, and needed there: the day its weeks count from. The month has the amount for each such weekday in it, from that day on. In a month before it the amount is 0: the category and its other automations get nothing, and with `keepExcess` false all that was left over is taken out.",
        ),
      keepExcess: z
        .boolean()
        .default(true)
        .describe(
          "What is left over above the amount stays in the category. False takes it out when applied, so the category is budgeted below 0: only if the person asks for that.",
        ),
    }),
  ])
  .describe(
    '`fixed-amount` budgets an amount every so often, `save-by-date` saves up for a month, `cover-schedule` for a scheduled payment, and `refill-up-to` tops up what was left over to an amount: {"kind":"fixed-amount","amount":"400","starting":"2027-01-01"}, {"kind":"save-by-date","amount":"1200","month":"2027-12","repeatsEveryMonths":12}, {"kind":"cover-schedule","schedule":"Rent"}, {"kind":"refill-up-to","amount":"600"}. The amount of a refill caps the whole category: its other automations add nothing to it, so tell the person if it has any. In a tracking budget only a category that rolls over has a leftover; any other gets the whole amount each month. The other kinds are made in Actual.',
  );

/** The day a refill's weeks count from; null for one by the month. */
function weeksFromOf({
  unit,
  starting,
}: Extract<z.output<typeof automationInput>, { kind: "refill-up-to" }>) {
  if (unit === "month" && starting !== undefined) {
    throw new ToolFailure(
      "invalid-request",
      '`starting` is only for an amount by the week: leave it out, or give `unit` "week".',
    );
  }
  if (unit === "week" && starting === undefined) {
    throw new ToolFailure(
      "invalid-request",
      '`unit` "week" needs `starting`: a day, YYYY-MM-DD, on the weekday each week begins. Ask the person which.',
    );
  }
  return starting ?? null;
}

/** What a call means by it. */
export function termsAsked(
  asked: z.output<typeof automationInput>,
  { format, schedules }: Pick<AutomationsShown, "format" | "schedules">,
): AutomationTerms {
  switch (asked.kind) {
    case "fixed-amount": {
      const { kind, every, unit, starting } = asked;
      const amount = signedCents(asked.amount, format);
      return { kind, amount, every, unit, starting };
    }
    case "save-by-date": {
      const { kind, month, repeatsEveryMonths } = asked;
      return {
        kind,
        amount: signedCents(asked.amount, format),
        month,
        everyMonths: repeatsEveryMonths ?? null,
      };
    }
    case "cover-schedule": {
      const { id } = pickSchedule(schedules, asked.schedule);
      return { kind: asked.kind, scheduleId: id, whenDue: asked.whenDue };
    }
    case "refill-up-to": {
      const { kind, keepExcess } = asked;
      const amount = signedCents(asked.amount, format);
      return { kind, amount, weeksFrom: weeksFromOf(asked), keepExcess };
    }
  }
}

export const automationSchema = z.strictObject({
  id: z
    .string()
    .describe("Made from what it says: another once it is changed in Actual."),
  kind: z
    .string()
    .describe(
      "As Actual's form calls it. `refill-up-to` has its amount; `refill-to-cap` is a refill alone, its cap apart or missing. `unknown` is one that this server can't read: say so.",
    ),
  amount: moneySchema.optional(),
  every: z.int().optional(),
  unit: z.enum(AUTOMATION_UNITS).optional(),
  starting: z.string().optional(),
  month: z.string().optional(),
  repeatsEveryMonths: z.int().nullable().optional(),
  over: z
    .literal(true)
    .optional()
    .describe("Its month has passed: it budgets nothing."),
  schedule: namedSchema
    .nullable()
    .optional()
    .describe("Null when it was deleted."),
  whenDue: z
    .boolean()
    .optional()
    .describe(
      "Budgeted all in the month it is due, as always in a tracking budget; false: saved up month by month.",
    ),
  keepExcess: z
    .boolean()
    .optional()
    .describe(
      "Of `refill-up-to`: what is left over above `amount` stays; false: applying takes it out.",
    ),
  scheduleCompleted: z
    .literal(true)
    .optional()
    .describe(
      "Its schedule is over, and Actual may budget for it all the same, as `wouldBudget` says: tell the person, who may want it deleted.",
    ),
  stored: z
    .record(z.string(), z.unknown())
    .optional()
    .describe(
      "Of one that is made in Actual only: what Actual stores of it, amounts in units of the currency.",
    ),
  priority: z
    .number()
    .nullable()
    .describe("Lower ones get money first; those with 0 even without any."),
  note: z.string().nullable(),
  wouldBudget: moneySchema
    .nullable()
    .describe(
      "Its part of the category's, below 0 when it takes money out; null when it can't be worked out.",
    ),
});

/** One that is there no more, so that it would budget nothing. */
export const deletedAutomationSchema = automationSchema.omit({
  wouldBudget: true,
});

export const categoryAutomationsSchema = z.strictObject({
  category: namedSchema,
  hidden: z.boolean(),
  keptIn: z
    .enum(["automations", "notes"])
    .describe(
      "`notes`: they are lines in the category's notes, in `noteLines`. They can be applied, but not created or deleted here: the person moves them to automations in Actual first.",
    ),
  automations: z
    .array(automationSchema)
    .describe("In Actual's order. Give all their ids to create or delete one."),
  noteLines: z.array(z.string()),
  wouldBudget: moneySchema
    .nullable()
    .describe(
      "What they ask for in the month, for this category alone: applying gives less if the money runs out. Below 0, applying takes money out of the category: tell the person. What it has budgeted already, if they are all `over`. Null when it can't be worked out: see `problem`.",
    ),
  problem: z.string().nullable(),
});

const PROBLEMS: Readonly<
  Record<NonNullable<CategoryAutomations["problem"]>, string>
> = {
  income: "Income has nothing to budget in this budget, so they do nothing.",
  unreadable: "What Actual stores of them can't be read.",
  "schedule-missing": "One is for a schedule that was deleted, or has no name.",
  "priorities-differ":
    "Those that save by a date or cover a schedule must have the same priority: the person changes it in Actual.",
  "income-in-notes":
    "They are lines in the notes of an income category, which can't be worked out here: the person moves them to automations in Actual.",
  "cannot-work-out": "Actual can't work them out: the person looks in Actual.",
};

function termsLine(
  terms: AutomationTerms,
  tracking: boolean,
  scheduleOf: (id: string) => Named | null,
  isDone: (id: string) => boolean,
  format: BudgetFormat,
) {
  switch (terms.kind) {
    case "fixed-amount": {
      const { every, unit, starting } = terms;
      return { amount: money(terms.amount, format), every, unit, starting };
    }
    case "save-by-date":
      return {
        amount: money(terms.amount, format),
        month: terms.month,
        repeatsEveryMonths: terms.everyMonths,
      };
    case "cover-schedule":
      return {
        schedule: scheduleOf(terms.scheduleId),
        whenDue: terms.whenDue || tracking,
        ...(isDone(terms.scheduleId)
          ? { scheduleCompleted: true as const }
          : {}),
      };
    case "refill-up-to": {
      const { weeksFrom, keepExcess } = terms;
      return {
        amount: money(terms.amount, format),
        ...(weeksFrom === null
          ? { unit: "month" as const }
          : { unit: "week" as const, starting: weeksFrom }),
        keepExcess,
      };
    }
  }
}

export interface AutomationsShown {
  readonly month: string;
  readonly categories: readonly (Named & { readonly hidden: boolean })[];
  readonly schedules: readonly Schedule[];
  readonly format: BudgetFormat;
  /** Whether it is a tracking budget. */
  readonly tracking: boolean;
}

/** What an answer about automations is written with, from an open budget. */
export async function readShown(
  open: BudgetView,
  month: string,
  today: string,
): Promise<AutomationsShown> {
  return {
    month,
    categories: (await open.categoryGroups()).flatMap((group) =>
      group.categories.map((it) => ({
        ...it,
        hidden: it.hidden || group.hidden,
      })),
    ),
    schedules: await open.schedules(today),
    format: await open.format(),
    // Refused here for a month that the budget doesn't have.
    tracking: (await open.budgetMonth(month)).type === "tracking",
  };
}

/** Says a category's automations, and one alone, for an answer. */
export function automationDescriber({
  month,
  categories,
  schedules,
  format,
  tracking,
}: AutomationsShown) {
  const scheduleOf = namer(
    schedules.map(({ id, name }) => ({ id, name: name ?? "" })),
  );
  const isDone = (id: string) =>
    schedules.some((it) => it.id === id && it.completed);
  const moneyOrNull = (cents: number | null) =>
    cents === null ? null : money(cents, format);
  const deleted = (
    automation: Automation,
  ): z.input<typeof deletedAutomationSchema> => {
    const { id, kind, terms, stored, priority, note } = automation;
    return {
      id,
      kind,
      ...(terms === null
        ? { stored }
        : termsLine(terms, tracking, scheduleOf, isDone, format)),
      ...(isOver(stored, month) ? { over: true as const } : {}),
      priority,
      note,
    };
  };
  const all = (
    found: CategoryAutomations,
  ): z.input<typeof categoryAutomationsSchema> => {
    const { categoryId: id, source, automations, noteLines } = found;
    const category = categories.find((it) => it.id === id);
    return {
      category: { id, name: category?.name ?? "" },
      hidden: category?.hidden === true,
      keptIn: source,
      automations: automations.map((one) => ({
        ...deleted(one),
        wouldBudget: moneyOrNull(one.amount),
      })),
      noteLines: [...noteLines],
      wouldBudget: moneyOrNull(found.projected),
      problem: found.problem === null ? null : PROBLEMS[found.problem],
    };
  };
  return { deleted, all };
}

export const shownInActualSchema = z
  .boolean()
  .describe(
    "Whether Actual's app shows automations. False: they work here, but the person sees none there until they turn on Goal templates and Budget automations UI in its experimental settings. Tell them.",
  );

/** The ids of what the category has, for a change of it to say. */
export const currentAutomationsInput = z
  .array(z.string())
  .max(200)
  .describe(
    "The ids of all the automations the category has now, in order, from list_budget_automations; [] for none. If it has others by now, nothing is changed.",
  );
