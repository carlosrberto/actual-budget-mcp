// Days and months as Actual writes them: `YYYY-MM-DD` and `YYYY-MM`,
// text that sorts as time does. Plain code on plain text, used by the
// adapter and by the tools; no clock, no time zone, no library.

/** A real calendar day written YYYY-MM-DD (2026-02-31 is not one). */
export function isDay(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const [year, month, day] = [match[1], match[2], match[3]].map(Number) as [
    number,
    number,
    number,
  ];
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

/** A real month written YYYY-MM. */
export function isMonth(value: string): boolean {
  return isDay(`${value}-01`);
}

/** The month a day is in. */
export function monthOf(day: string): string {
  return day.slice(0, 7);
}

/** The month `count` months after `month` (before it, when negative). */
export function addMonths(month: string, count: number): string {
  const index =
    Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + count;
  const year = String(Math.floor(index / 12)).padStart(4, "0");
  return `${year}-${String((index % 12) + 1).padStart(2, "0")}`;
}

/** The day `count` days after `day` (before it, when negative). */
export function addDays(day: string, count: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}

export function firstDayOf(month: string): string {
  return `${month}-01`;
}

export function lastDayOf(month: string): string {
  return addDays(firstDayOf(addMonths(month, 1)), -1);
}

/** Whole days from `from` to `to`. */
export function daysBetween(from: string, to: string): number {
  return Math.round(
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) /
      86_400_000,
  );
}

/** How many months `start` to `end` spans, both counted; 0 or less when reversed. */
export function countMonths(start: string, end: string): number {
  const index = (month: string) =>
    Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7));
  return index(end) - index(start) + 1;
}

/** Every month from `start` to `end`, both included. */
export function monthsFrom(start: string, end: string): string[] {
  const count = Math.max(0, countMonths(start, end));
  return Array.from({ length: count }, (_, index) => addMonths(start, index));
}

/** The day it is now, in this process's time zone, as Actual's `currentDay()`. */
export function dayOf(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
