// What the tests of budgeted amounts share: a tool's answer, and what a
// month of a fresh download has.

import type { GetBudgetMonthOutput } from "../../src/tools/get-budget-month.js";
import type { Writer } from "./writes.js";

interface BeforeAndNow {
  readonly before: { readonly cents: number };
  readonly now: { readonly cents: number };
}

export interface BudgetedAnswer {
  readonly changed: boolean;
  readonly categories: readonly {
    readonly category: { readonly name: string };
    readonly hidden: boolean;
    readonly changed: boolean;
    readonly budgeted: BeforeAndNow;
    readonly balance: BeforeAndNow;
    readonly negative?: boolean;
  }[];
  readonly toBudget?: BeforeAndNow;
  readonly totals: GetBudgetMonthOutput["totals"];
}

export const from = (before: number, now: number) => ({
  before: { cents: before },
  now: { cents: now },
});

/** A month's totals, and each category's line by its name. */
export async function monthOf(by: Writer, month: string) {
  const answer = await by.call<GetBudgetMonthOutput>("get_budget_month", {
    month,
    includeHidden: true,
  });
  const lines = answer.groups.flatMap((group) => group.categories);
  return {
    totals: answer.totals,
    lines: new Map(lines.map((line) => [line.name, line])),
    budgeted: Object.fromEntries(
      lines.flatMap(({ name, budgeted }) =>
        budgeted === undefined ? [] : [[name, budgeted.cents]],
      ),
    ),
  };
}
