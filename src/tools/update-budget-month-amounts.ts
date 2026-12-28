// update_budget_month_amounts: sets what is budgeted for one or more
// categories in one month, all or none (decision 0038). The call says what
// each has now, and the adapter refuses them all if one has another amount
// (src/actual/budget-rules.ts).

import * as z from "zod";
import { MAX_BUDGETED } from "../actual/budget-rules.js";
import {
  budgetedInput,
  budgetedMonthInput,
  budgetedOutput,
  describeBudgeted,
  HOW_WRITTEN,
  namingRefused,
} from "./budgeted-amounts.js";
import { defineChange } from "./define-change.js";
import { signedCents } from "./money.js";
import { namedInput, pick } from "./named.js";

const input = z.strictObject({
  month: budgetedMonthInput,
  categories: z
    .array(
      z.strictObject({
        category: namedInput("category"),
        amount: budgetedInput.describe(
          `What it should have budgeted in all, not what to add. ${HOW_WRITTEN}`,
        ),
        currentAmount: budgetedInput.describe(
          "What it has budgeted now, written the same way: `budgeted` as get_budget_month gives it, not `balance`. If it isn't so by now, nothing is changed.",
        ),
      }),
    )
    .min(1)
    .max(MAX_BUDGETED)
    .describe("Each category once."),
});

export const updateBudgetMonthAmounts = defineChange({
  name: "update_budget_month_amounts",
  title: "Set budgeted amounts",
  description: `Sets how much is budgeted for 1 to ${MAX_BUDGETED} categories in one month of the person's budget, and answers with each before and after. All or none: if one can't be set, none is, and the error says which and why. Only when the person asks for it. To take money from one category for another, use move_budgeted_amount. Read get_budget_month first for what each has now. Income has a budgeted amount only in a tracking budget.`,
  input,
  output: budgetedOutput,
  destructive: true,
  idempotent: true,
  // Each has its `currentAmount`.
  repeat: { by: "expected-state", states: ["categories"] },
  run: ({ month, categories }, { budget }) =>
    budget.edit(async (open) => {
      const all = (await open.categoryGroups()).flatMap(
        (group) => group.categories,
      );
      const format = await open.format();
      const picked = categories.map(({ category }) =>
        pick(all, category, "category"),
      );
      const asked = categories.map((item) => ({
        categoryId: pick(all, item.category, "category").id,
        current: signedCents(item.currentAmount, format),
        amount: signedCents(item.amount, format),
      }));
      const done = await namingRefused(
        open.setBudgeted({ month, categories: asked }),
        Object.fromEntries(
          picked.map((category, index) => [`categories[${index}]`, category]),
        ),
      );
      return describeBudgeted(
        done,
        picked.map(({ id }) => id),
        format,
      );
    }),
});
