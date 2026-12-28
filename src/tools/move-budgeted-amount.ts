// move_budgeted_amount: moves part of what is budgeted for one category to
// another in one month, as Actual's app does, with its line in the month's
// notes (decision 0038). The call says what both have now: that is what
// keeps a repeat from moving it twice (src/actual/budget-rules.ts).

import * as z from "zod";
import {
  budgetedInput,
  budgetedMonthInput,
  budgetedOutput,
  describeBudgeted,
  HOW_WRITTEN,
  namingRefused,
} from "./budgeted-amounts.js";
import { defineChange } from "./define-change.js";
import { signedCents, unsignedCents } from "./money.js";
import { namedInput, pick } from "./named.js";
import { amountInput } from "./transaction-input.js";
import { ToolFailure } from "./types.js";

const input = z.strictObject({
  month: budgetedMonthInput,
  from: namedInput("category").describe(
    "The spending category to take it from: its id, or its exact name (list_categories).",
  ),
  to: namedInput("category").describe(
    "The spending category to give it to: its id, or its exact name.",
  ),
  amount: amountInput,
  fromBudgeted: budgetedInput.describe(
    `What \`from\` has budgeted now: \`budgeted\` as get_budget_month gives it, not \`balance\`, which can have money from earlier months. If it isn't so by now, nothing is moved. ${HOW_WRITTEN}`,
  ),
  toBudgeted: budgetedInput.describe(
    "What `to` has budgeted now, the same way.",
  ),
});

export const moveBudgetedAmount = defineChange({
  name: "move_budgeted_amount",
  title: "Move money between categories",
  description:
    "Moves part of what is budgeted for one category to another, in one month of the person's budget, both sides or neither, and adds a line saying so to the month's notes, as Actual's app does. It may leave the first category negative: the answer says so. Only when the person asks for it. Read get_budget_month first for what both have now. To give a category money that is still to budget, use update_budget_month_amounts. Not for money moved between accounts: that is create_transfer.",
  input,
  output: budgetedOutput,
  destructive: true,
  // The amounts that both have now make a repeat find it done.
  idempotent: true,
  repeat: { by: "expected-state", states: ["fromBudgeted", "toBudgeted"] },
  run: (asked, { budget }) =>
    budget.edit(async (open) => {
      const all = (await open.categoryGroups()).flatMap(
        (group) => group.categories,
      );
      const format = await open.format();
      const from = pick(all, asked.from, "category");
      const to = pick(all, asked.to, "category");
      const amount = unsignedCents(asked.amount, format);
      if (amount === 0) {
        throw new ToolFailure("invalid-request", "The amount can't be 0.");
      }
      const done = await namingRefused(
        open.moveBudgeted({
          month: asked.month,
          fromId: from.id,
          toId: to.id,
          amount,
          fromBudgeted: signedCents(asked.fromBudgeted, format),
          toBudgeted: signedCents(asked.toBudgeted, format),
        }),
        { "`from`": from, "`to`": to },
      );
      return describeBudgeted(done, [from.id, to.id], format);
    }),
});
