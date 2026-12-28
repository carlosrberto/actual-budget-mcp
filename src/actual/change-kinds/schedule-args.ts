// A schedule's amount and its dates, as they came from another process,
// checked: what the changes of a schedule share.

import { isRecord, isTextOrNull, MALFORMED } from "../plain-data.js";
import type { Recurrence, ScheduleAmount, ScheduleDates } from "../types.js";

export function amountFrom(value: unknown): ScheduleAmount | typeof MALFORMED {
  if (!isRecord(value)) return MALFORMED;
  const { kind, from, to } = value;
  return (kind === "exact" || kind === "approximate" || kind === "range") &&
    typeof from === "number" &&
    typeof to === "number"
    ? { kind, from, to }
    : MALFORMED;
}

const FREQUENCIES = ["daily", "weekly", "monthly", "yearly"] as const;
const WEEKENDS = ["kept", "moved-before", "moved-after"] as const;

function chosenDays(value: unknown): Recurrence["on"] | typeof MALFORMED {
  if (!Array.isArray(value)) return MALFORMED;
  const days = value.flatMap((item) =>
    isRecord(item) &&
    typeof item.day === "string" &&
    typeof item.nth === "number"
      ? [{ day: item.day, nth: item.nth }]
      : [],
  );
  return days.length === value.length ? days : MALFORMED;
}

function repeatsFrom(value: unknown): Recurrence | typeof MALFORMED {
  if (!isRecord(value)) return MALFORMED;
  const { interval, start, endDate, endsAfter } = value;
  const frequency = FREQUENCIES.find((name) => name === value.frequency);
  const weekends = WEEKENDS.find((name) => name === value.weekends);
  const on = chosenDays(value.on);
  return frequency !== undefined &&
    weekends !== undefined &&
    on !== MALFORMED &&
    typeof interval === "number" &&
    typeof start === "string" &&
    isTextOrNull(endDate) &&
    (endsAfter === null || typeof endsAfter === "number")
    ? { frequency, interval, on, start, endDate, endsAfter, weekends }
    : MALFORMED;
}

export function datesFrom(value: unknown): ScheduleDates | typeof MALFORMED {
  if (!isRecord(value)) return MALFORMED;
  if (typeof value.once === "string") return { once: value.once };
  const repeats = repeatsFrom(value.repeats);
  return repeats === MALFORMED ? MALFORMED : { repeats };
}
