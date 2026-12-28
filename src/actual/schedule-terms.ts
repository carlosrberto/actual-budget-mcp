// How much a schedule expects and when it falls, from the conditions Actual
// keeps to what this server says, and back. Plain code on plain data: no
// library, so each case is tested without Actual.
//
// Read in @actual-app/api 26.12.0 (loot-core, in dist/index.js):
// - a schedule is a rule whose conditions say its payee, account, amount and
//   date. `schedule/update` replaces the first condition it recognizes for
//   each (`extractScheduleConds`, `updateConditions`): an amount that `is`,
//   `isapprox` or `isbetween`, a date that `is` or `isapprox`. With none it
//   recognizes, it adds another, and the rule then asks for both;
// - an amount condition may count money in or out alone (`options.inflow`,
//   `options.outflow`), which a schedule's never does;
// - a repetition is a `RecurConfig`. Its `patterns`, the chosen days, count
//   only for a monthly one (`recurConfigToRSchedule`), and `skipWeekend`
//   needs a `weekendSolveMode`: the app's editor starts with "after".

import { addDays, isDay } from "./days.js";
import { isRecord } from "./plain-data.js";
import type { Recurrence, ScheduleAmount, ScheduleDates } from "./types.js";

/** A condition of a rule, by the names Actual's library gives its fields. */
export interface RuleCondition {
  readonly field: string;
  readonly op: string;
  readonly value: unknown;
}

/**
 * The next day a schedule falls on after another. Not to be able to tell
 * isn't to have none: only a schedule that surely has none is over.
 */
export type LaterDay =
  | { readonly kind: "on"; readonly day: string }
  | { readonly kind: "none" }
  | { readonly kind: "unknown" };

/** What the conditions of a schedule's rule say. */
export interface ScheduleTerms {
  readonly amount: ScheduleAmount | null;
  readonly dates: ScheduleDates | null;
  /**
   * The value of the date condition Actual works the next date out from: the
   * first it recognizes, whatever else the rule says of the date. As stored,
   * to be given back to Actual; null with none.
   */
  readonly actualDate: unknown;
  /**
   * Whether a change of it replaces what is there: not when the rule was
   * changed by hand to say it in a way that a schedule doesn't.
   */
  readonly canChange: { readonly amount: boolean; readonly dates: boolean };
  /** A payment made up to two days before counts, unless it posts by itself. */
  readonly approximateDay: boolean;
}

const integerOrNull = (value: unknown) =>
  typeof value === "number" && Number.isSafeInteger(value) ? value : null;

const textOrNull = (value: unknown) =>
  typeof value === "string" && value !== "" ? value : null;

export function amountOf(op: unknown, value: unknown): ScheduleAmount | null {
  if (isRecord(value)) {
    const from = integerOrNull(value.num1);
    const to = integerOrNull(value.num2);
    if (from === null || to === null) return null;
    return {
      kind: "range",
      from: Math.min(from, to),
      to: Math.max(from, to),
    };
  }
  const amount = integerOrNull(value);
  if (amount === null) return null;
  const kind = op === "isapprox" ? "approximate" : "exact";
  return { kind, from: amount, to: amount };
}

export function isRecurring(date: unknown): date is Record<string, unknown> {
  return isRecord(date) && "frequency" in date;
}

export const FREQUENCIES = ["daily", "weekly", "monthly", "yearly"] as const;

export function recurrenceOf(date: unknown): Recurrence | null {
  if (!isRecurring(date)) return null;
  const frequency = FREQUENCIES.find((name) => name === date.frequency);
  if (frequency === undefined) return null;
  const patterns =
    frequency === "monthly" && Array.isArray(date.patterns)
      ? date.patterns.filter(isRecord)
      : [];
  return {
    frequency,
    interval: integerOrNull(date.interval) ?? 1,
    on: patterns.flatMap(({ type, value }) => {
      const nth = integerOrNull(value);
      return typeof type === "string" && nth !== null
        ? [{ day: type, nth }]
        : [];
    }),
    start: String(date.start),
    endDate: date.endMode === "on_date" ? textOrNull(date.endDate) : null,
    endsAfter:
      date.endMode === "after_n_occurrences"
        ? integerOrNull(date.endOccurrences)
        : null,
    weekends:
      date.skipWeekend === true
        ? date.weekendSolveMode === "before"
          ? "moved-before"
          : "moved-after"
        : "kept",
  };
}

/** Actual's `RecurConfig` for a repetition. */
export function configOf(repeats: Recurrence) {
  const { frequency, interval, on, start, endDate, endsAfter } = repeats;
  return {
    frequency,
    interval,
    start,
    patterns: on.map(({ day, nth }) => ({ type: day, value: nth })),
    skipWeekend: repeats.weekends !== "kept",
    weekendSolveMode: repeats.weekends === "moved-before" ? "before" : "after",
    ...(endDate !== null
      ? { endMode: "on_date", endDate }
      : endsAfter !== null
        ? { endMode: "after_n_occurrences", endOccurrences: endsAfter }
        : { endMode: "never" }),
  } as const;
}

function datesOf(value: unknown): ScheduleDates | null {
  if (typeof value === "string") return isDay(value) ? { once: value } : null;
  const repeats = recurrenceOf(value);
  return repeats === null ? null : { repeats };
}

const DATE_OPS = ["is", "isapprox"];

/** The one condition on a field, if it is one that a schedule has. */
function only(
  conditions: readonly RuleCondition[],
  field: string,
  ops: readonly string[],
) {
  const [found, another] = conditions.filter((cond) => cond.field === field);
  return found !== undefined && another === undefined && ops.includes(found.op)
    ? found
    : undefined;
}

export function termsOf(conditions: readonly RuleCondition[]): ScheduleTerms {
  const paid = only(conditions, "amount", ["is", "isapprox", "isbetween"]);
  const day = only(conditions, "date", DATE_OPS);
  const options = (paid as { options?: unknown } | undefined)?.options;
  const oneWay = isRecord(options) && (options.inflow || options.outflow);
  const amount =
    paid === undefined || oneWay ? null : amountOf(paid.op, paid.value);
  const dates = day === undefined ? null : datesOf(day.value);
  return {
    amount,
    dates,
    actualDate:
      conditions.find(
        ({ field, op }) => field === "date" && DATE_OPS.includes(op),
      )?.value ?? null,
    canChange: { amount: amount !== null, dates: dates !== null },
    approximateDay:
      conditions.find((cond) => cond.field === "date")?.op !== "is",
  };
}

/**
 * The earliest day a payment may have to count for the one due on `day`
 * (`getScheduleOccurrenceMatchStartDate`, src/shared/schedules.ts).
 */
export function countsFrom(
  day: string,
  approximateDay: boolean,
  postsAutomatically: boolean,
): string {
  return approximateDay && !postsAutomatically ? addDays(day, -2) : day;
}

export function amountCondition({ kind, from, to }: ScheduleAmount) {
  if (kind === "range") {
    const value = { num1: from, num2: to };
    return { field: "amount", op: "isbetween", value } as const;
  }
  const op = kind === "approximate" ? "isapprox" : "is";
  return { field: "amount", op, value: from } as const;
}

export function dateCondition(dates: ScheduleDates, approximateDay: boolean) {
  return {
    field: "date",
    op: approximateDay ? "isapprox" : "is",
    value: "once" in dates ? dates.once : configOf(dates.repeats),
  } as const;
}

export function sameAmount(
  one: ScheduleAmount | null,
  other: ScheduleAmount | null,
): boolean {
  return (
    one?.kind === other?.kind &&
    one?.from === other?.from &&
    one?.to === other?.to
  );
}

/** Its chosen days in one order: which was said first makes no difference. */
const daysOf = ({ on }: Recurrence) =>
  on
    .map(({ day, nth }) => `${day} ${nth}`)
    .sort()
    .join();

export function sameDates(
  one: ScheduleDates | null,
  other: ScheduleDates | null,
): boolean {
  if (one === null || other === null) return one === other;
  if ("once" in one || "once" in other) {
    return "once" in one && "once" in other && one.once === other.once;
  }
  const [a, b] = [one.repeats, other.repeats];
  return (
    a.frequency === b.frequency &&
    a.interval === b.interval &&
    a.start === b.start &&
    a.endDate === b.endDate &&
    a.endsAfter === b.endsAfter &&
    a.weekends === b.weekends &&
    daysOf(a) === daysOf(b)
  );
}
