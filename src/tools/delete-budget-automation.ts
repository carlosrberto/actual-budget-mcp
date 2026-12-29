// delete_budget_automation: removes one of a category's automations, of any
// kind (decision 0046). As create_budget_automation, it says what the
// category has now.

import * as z from "zod";
import { monthOf } from "../actual/days.js";
import {
  automationDescriber,
  categoryAutomationsSchema,
  currentAutomationsInput,
  deletedAutomationSchema,
  readShown,
  shownInActualSchema,
} from "./automation-line.js";
import { defineChange, ON_YES } from "./define-change.js";
import { currencyOf, currencySchema } from "./money.js";
import { namedInput, pick } from "./named.js";

const input = z.strictObject({
  category: namedInput("category"),
  automation: z
    .string()
    .min(1)
    .describe("The id of the one to delete: one of `currentAutomations`."),
  currentAutomations: currentAutomationsInput,
});

const output = z.strictObject({
  currency: currencySchema,
  deleted: deletedAutomationSchema
    .nullable()
    .describe(
      "The one deleted, as it was; null when an earlier, equal call had deleted it already.",
    ),
  month: z.string().describe("This month, which `wouldBudget` is of."),
  shownInActual: shownInActualSchema,
  now: categoryAutomationsSchema.describe("What the category has left."),
});

export const deleteBudgetAutomation = defineChange({
  name: "delete_budget_automation",
  title: "Delete a budget automation",
  description: `Removes one automation from a category, of any kind; the others stay as they are. ${ON_YES} It can't be undone here, and one of a kind that only Actual makes can be made again only there. What is budgeted already stays. Refused for a category whose automations are lines in its notes.`,
  input,
  output,
  destructive: true,
  idempotent: true,
  repeat: {
    by: "expected-state",
    states: ["automation", "currentAutomations"],
  },
  run: ({ category, automation, currentAutomations }, { budget, today }) =>
    budget.edit(async (open) => {
      const month = monthOf(today());
      const shown = await readShown(open, month, today());
      const describe = automationDescriber(shown);
      const { removed, shownInActual, now } = await open.deleteAutomation({
        categoryId: pick(shown.categories, category, "category").id,
        automationId: automation,
        current: currentAutomations,
        month,
      });
      return {
        currency: currencyOf(shown.format),
        deleted: removed === null ? null : describe.deleted(removed),
        month,
        shownInActual,
        now: describe.all(now),
      };
    }),
});
