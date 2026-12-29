// apply_budget_automations: budgets, in one month, what the automations of the
// named categories ask for (decision 0046). Actual works it out in one copy of
// the budget, opened to read and thrown away, as applying there also writes in
// other categories (src/actual/rehearse-automations.ts). If that gives what
// the call says, which is what the person said yes to, those amounts and
// nothing else are set, as update_budget_month_amounts sets them.

import * as z from "zod";
import { checkAsPreviewed } from "../actual/automation-rules.js";
import { checkAmounts, MAX_BUDGETED } from "../actual/budget-rules.js";
import {
  budgetedInput,
  budgetedMonthInput,
  budgetedOutput,
  describeBudgeted,
} from "./budgeted-amounts.js";
import { defineChange, ON_YES } from "./define-change.js";
import { exactCents } from "./money.js";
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
        newAmount: budgetedInput.describe(
          "What it will have, as the person saw it and said yes to. If the automations give any category another amount by now, nothing is changed, and the error says which amounts they give.",
        ),
      }),
    )
    .min(1)
    .max(MAX_BUDGETED)
    .describe(
      "Each category once, as `toApply` of list_budget_automations gives it. The others are left as they are.",
    ),
});

export const applyBudgetAutomations = defineChange({
  name: "apply_budget_automations",
  title: "Apply budget automations",
  description: `Budgets what the automations of 1 to ${MAX_BUDGETED} categories ask for in one month, in place of what each has budgeted, and answers with each before and after. ${ON_YES} First call list_budget_automations with those \`categories\`, and show them \`ifApplied\`: this sets those amounts, or nothing. Applied together they share what is left to budget, by priority: one may get less than it asks for, and one with priority 0 is budgeted even without money. All or none: if one can't be applied, none is, and the error says which, by its place in the list from 0, and why.`,
  input,
  output: budgetedOutput,
  destructive: true,
  idempotent: true,
  // Each has its `currentAmount` and its `newAmount`.
  repeat: { by: "expected-state", states: ["categories"] },
  run: async ({ month, categories }, { budget }) => {
    const { format, asked } = await budget.read(async (open) => {
      const all = (await open.categoryGroups()).flatMap(
        (group) => group.categories,
      );
      const format = await open.format();
      const asked = categories.map((item) => ({
        categoryId: pick(all, item.category, "category").id,
        current: exactCents(item.currentAmount),
        amount: exactCents(item.newAmount),
      }));
      const now = await open.budgetMonth(month);
      // None to set: as after a first call whose answer was lost. Applied
      // again, Actual may give more in a tracking budget, as the income it
      // budgeted the first time is there.
      if (checkAmounts({ month, categories: asked }, now, format).length > 0) {
        const categoryIds = asked.map(({ categoryId }) => categoryId);
        const given = await open.rehearseAutomations({ month, categoryIds });
        checkAsPreviewed(asked, given, format);
      }
      return { format, asked };
    });
    // Checked again there, on the copy that is saved: each has one of the two
    // amounts the call says, or none is set.
    return budget.edit(async (open) =>
      describeBudgeted(
        await open.setBudgeted({ month, categories: asked }),
        asked.map(({ categoryId }) => categoryId),
        format,
      ),
    );
  },
});
