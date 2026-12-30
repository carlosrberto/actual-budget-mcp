// create_budget_automation: adds an automation to a category (decision 0046).
// Actual saves a category's list whole, so the call says what it has now,
// which is also what makes a repeat safe: automations have no id to find one
// by. What one must be is the adapter's to check
// (src/actual/automation-rules.ts).

import * as z from "zod";
import { monthOf } from "../actual/days.js";
import {
  automationDescriber,
  automationInput,
  categoryAutomationsSchema,
  currentAutomationsInput,
  readShown,
  shownInActualSchema,
  termsAsked,
} from "./automation-line.js";
import { defineChange, ON_YES } from "./define-change.js";
import { currencyOf, currencySchema } from "./money.js";
import { namedInput, pick } from "./named.js";

const input = z.strictObject({
  category: namedInput("category"),
  automation: automationInput,
  currentAutomations: currentAutomationsInput,
});

const output = z.strictObject({
  currency: currencySchema,
  created: z
    .boolean()
    .describe("False when an earlier, equal call had created it already."),
  month: z.string().describe("This month, which `wouldBudget` is of."),
  shownInActual: shownInActualSchema,
  now: categoryAutomationsSchema.describe(
    "The category's automations now, the new one last.",
  ),
});

export const createBudgetAutomation = defineChange({
  name: "create_budget_automation",
  title: "Create a budget automation",
  description: `Adds one automation to a category, of four kinds: a fixed amount, saving by a date, covering a schedule, or refilling up to an amount. The others it has stay as they are, but a refill caps them: refused if the category has a cap already, as a \`balance-cap\`, a \`refill-up-to\` or inside another. ${ON_YES} First call list_budget_automations with \`tryNew\`, and show them what it would budget. This budgets nothing now, and nothing by itself later: someone applies it to each month (apply_budget_automations). Refused for a category whose automations are lines in its notes: the person moves them to automations in Actual first.`,
  input,
  output,
  destructive: false,
  // The list the call says it has isn't there any more.
  idempotent: true,
  repeat: { by: "expected-state", states: ["currentAutomations"] },
  run: ({ category, automation, currentAutomations }, { budget, today }) =>
    budget.edit(async (open) => {
      const month = monthOf(today());
      const shown = await readShown(open, month, today());
      const describe = automationDescriber(shown);
      const { changed, shownInActual, now } = await open.createAutomation({
        categoryId: pick(shown.categories, category, "category").id,
        terms: termsAsked(automation, shown),
        current: currentAutomations,
        month,
      });
      return {
        currency: currencyOf(shown.format),
        created: changed,
        month,
        shownInActual,
        now: describe.all(now),
      };
    }),
});
