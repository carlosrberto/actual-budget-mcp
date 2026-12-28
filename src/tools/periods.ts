// Days and months as arguments: their schemas, and the ranges they make.

import * as z from "zod";
import {
  addMonths,
  countMonths,
  firstDayOf,
  isDay,
  isMonth,
  lastDayOf,
  monthOf,
  monthsFrom,
} from "../actual/days.js";
import { ToolFailure } from "./types.js";

export const daySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Write a day as YYYY-MM-DD.")
  .refine(isDay, "That day doesn't exist.");

export const monthSchema = z
  .string()
  .regex(/^\d{4}-\d{2}$/, "Write a month as YYYY-MM.")
  .refine(isMonth, "That month doesn't exist.");

export interface DayRange {
  readonly start: string;
  readonly end: string;
}

function checkOrder(start: string | undefined, end: string | undefined): void {
  if (start !== undefined && end !== undefined && start > end) {
    throw new ToolFailure("invalid-request", "`start` is after `end`.");
  }
}

/** The days asked for, open where none was; reversed ones are refused. */
export function openRange(asked: {
  start?: string | undefined;
  end?: string | undefined;
}): Partial<DayRange> {
  checkOrder(asked.start, asked.end);
  return {
    ...(asked.start === undefined ? {} : { start: asked.start }),
    ...(asked.end === undefined ? {} : { end: asked.end }),
  };
}

/**
 * The days asked for. Without an end, to the last day of the current
 * month (of `start`'s, if that is later); without a start, from the
 * first day of the end's month. So neither is the whole current month.
 * By month, without a start it is a year, the end's month last, and at
 * most as many months as any answer by month covers.
 */
export function monthlyRange(
  asked: { start?: string | undefined; end?: string | undefined },
  today: string,
  byMonth = false,
): DayRange {
  const { start } = asked;
  const latest = start !== undefined && start > today ? start : today;
  const end = asked.end ?? lastDayOf(monthOf(latest));
  checkOrder(start, end);
  const months = byMonth ? DEFAULT_MONTHS : 1;
  const first = start ?? firstDayOf(addMonths(monthOf(end), 1 - months));
  if (byMonth) checkCount(monthOf(first), monthOf(end));
  return { start: first, end };
}

/** The most months one answer covers. */
export const MAX_MONTHS = 60;

/** The months a tool lists when none is asked for: a year, this month last. */
const DEFAULT_MONTHS = 12;

function checkCount(first: string, last: string): void {
  if (countMonths(first, last) > MAX_MONTHS) {
    throw new ToolFailure(
      "invalid-request",
      `Ask for at most ${MAX_MONTHS} months at once.`,
    );
  }
}

export const monthRangeInput = {
  start: monthSchema
    .optional()
    .describe(
      `First month, YYYY-MM. Default: ${DEFAULT_MONTHS - 1} months before \`end\`.`,
    ),
  end: monthSchema
    .optional()
    .describe(
      `Last month, YYYY-MM, included. Default: the current month. At most ${MAX_MONTHS} months in all.`,
    ),
};

/** The months asked for, or the year up to this one. */
export function monthRange(
  asked: { start?: string | undefined; end?: string | undefined },
  today: string,
): string[] {
  const { start } = asked;
  const current = monthOf(today);
  const end =
    asked.end ?? (start !== undefined && start > current ? start : current);
  checkOrder(start, end);
  const first = start ?? addMonths(end, 1 - DEFAULT_MONTHS);
  checkCount(first, end);
  return monthsFrom(first, end);
}
