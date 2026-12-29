// apply_budget_automations: budgets, in one month, what the automations of the
// named categories ask for (decision 0046). Actual works it out in one copy of
// the budget, thrown away, as applying there also writes in other categories
// (src/actual/rehearse-automations.ts). Then the amounts, and nothing else,
// are set as update_budget_month_amounts sets them, which refuses a present
// amount that is out of date.

import * as z from "zod";
import { checkTogether, MAX_BUDGETED } from "../actual/budget-rules.js";
import {
  budgetedInput,
  budgetedMonthInput,
  budgetedOutput,
  describeBudgeted,
} from "./budgeted-amounts.js";
import { defineChange, ON_YES } from "./define-change.js";
import { signedCents } from "./money.js";
import { namedInput, pick } from "./named.js";

const input = z.strictObject({
  month: budgetedMonthInput,
  categories: z
    .array(
      z.strictObject({
        category: namedInput("category"),
        currentAmount: budgetedInput.describe(
          "What it has budgeted now, as text in the budget's currency, not in cents: \"400.00\". It is replaced; if it isn't so by now, nothing is changed.",
        ),
      }),
    )
    .min(1)
    .max(MAX_BUDGETED)
    .describe("Each category once. The others are left as they are."),
});

export const applyBudgetAutomations = defineChange({
  name: "apply_budget_automations",
  title: "Apply budget automations",
  description: `Budgets what the automations of 1 to ${MAX_BUDGETED} categories ask for in one month, in place of what each has budgeted, and answers with each before and after. ${ON_YES} First call list_budget_automations with those \`categories\`, and show them \`ifApplied\`. Applied together they share what is left to budget, by priority: one may get less than it asks for, and one with priority 0 is budgeted even without money. All or none: if one can't be applied, none is, and the error says which, by its place in the list from 0, and why.`,
  input,
  output: budgetedOutput,
  destructive: true,
  idempotent: true,
  // Each has its `currentAmount`.
  repeat: { by: "expected-state", states: ["categories"] },
  run: async ({ month, categories }, { budget }) => {
    const { format, asked } = await budget.edit(async (open) => {
      const all = (await open.categoryGroups()).flatMap(
        (group) => group.categories,
      );
      const format = await open.format();
      const current = categories.map((item) => ({
        categoryId: pick(all, item.category, "category").id,
        current: signedCents(item.currentAmount, format),
      }));
      const rehearsed = await open.rehearseAutomations({
        month,
        categoryIds: current.map(({ categoryId }) => categoryId),
      });
      const asked = current.map((item, index) => ({
        ...item,
        amount: rehearsed.categories[index]?.amount ?? item.current,
      }));
      // In a tracking budget Actual gives more the second time, as income it
      // budgeted the first is there: a repeat must not take that for its own.
      checkTogether(asked, rehearsed.before, format);
      return { format, asked };
    });
    return budget.edit(async (open) =>
      describeBudgeted(
        await open.setBudgeted({ month, categories: asked }),
        asked.map(({ categoryId }) => categoryId),
        format,
      ),
    );
  },
});
