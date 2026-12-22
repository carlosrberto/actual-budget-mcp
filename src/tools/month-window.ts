// The months of a request that the budget has. A budget starts three
// months before its first transaction, so the default window can reach
// back past it: those months are left out and said so. A month asked for
// by name that the budget doesn't have is an error.

import { monthRange } from "./periods.js";
import { ToolFailure } from "./types.js";

export interface MonthWindow {
  readonly months: readonly string[];
  /** Months of the default window the budget doesn't have. */
  readonly missing: number;
}

/** Why the default window can be shorter than asked. */
export const MISSING_MONTHS =
  "The budget starts three months before its first transaction and has nothing earlier.";

export function monthWindow(
  budgetMonths: readonly string[],
  asked: { start?: string | undefined; end?: string | undefined },
  today: string,
): MonthWindow {
  const has = new Set(budgetMonths);
  for (const month of [asked.start, asked.end]) {
    if (month !== undefined && !has.has(month)) {
      throw new ToolFailure(
        "not-found",
        "The budget doesn't have every month asked for. list_budget_months, with no arguments, says its first and last.",
      );
    }
  }
  const wanted = monthRange(asked, today);
  const months = wanted.filter((month) => has.has(month));
  return { months, missing: wanted.length - months.length };
}
