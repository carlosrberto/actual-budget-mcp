// list_budget_automations: each category's automations, and what they would
// budget in a month (decision 0046). It also answers what applying some of
// them together would leave, and what one that isn't there would budget, so
// that a change can be shown before it is made. Nothing is saved.

import * as z from "zod";
import { categoryIn, MAX_BUDGETED } from "../actual/budget-rules.js";
import { monthOf } from "../actual/days.js";
import type { AutomationsRehearsed, BudgetFormat } from "../actual/index.js";
import {
  automationDescriber,
  automationInput,
  categoryAutomationsSchema,
  readShown,
  shownInActualSchema,
  termsAsked,
} from "./automation-line.js";
import { defineTool, READS_ONLY } from "./define-tool.js";
import {
  currencyOf,
  currencySchema,
  exactAmount,
  money,
  moneySchema,
} from "./money.js";
import {
  namedInput,
  namedSchema,
  pick,
  pickAll,
  severalInput,
} from "./named.js";
import { monthSchema } from "./periods.js";
import { ToolFailure } from "./types.js";

const input = z.strictObject({
  month: monthSchema
    .optional()
    .describe("The month to work them out for, YYYY-MM; this one if left out."),
  categories: severalInput()
    .optional()
    .describe(
      `Only these, by id or exact name, up to ${MAX_BUDGETED}; the answer then has \`ifApplied\` too: what each would have once they are applied together. Give it before apply_budget_automations.`,
    ),
  tryNew: z
    .strictObject({
      category: namedInput("category"),
      automation: automationInput,
    })
    .optional()
    .describe(
      "One to create, to see what it would budget: it is counted, last in its category, and not saved. The answer has that category alone. Not with `categories`.",
    ),
});

const output = z.strictObject({
  currency: currencySchema,
  month: z.string(),
  shownInActual: shownInActualSchema,
  categories: z
    .array(categoryAutomationsSchema)
    .describe("Only categories that have some."),
  ifApplied: z
    .array(
      z.strictObject({
        category: namedSchema,
        budgeted: z.strictObject({ now: moneySchema, after: moneySchema }),
        toApply: z
          .strictObject({
            category: z.string(),
            currentAmount: z.string(),
            newAmount: z.string(),
          })
          .describe(
            "To give apply_budget_automations in `categories`, just as it is, once the person has said yes to `budgeted`.",
          ),
        short: moneySchema
          .nullable()
          .describe(
            "How much less than they ask for, as there isn't enough to budget; null when it is all there. In a tracking budget, apply the income categories first, in a call of their own: what they budget is there only after it.",
          ),
      }),
    )
    .nullable()
    .describe(
      "Only with `categories`; null as well when one of them has none, or a `problem`: then none can be applied with it.",
    ),
});

export function describeRehearsed(
  { before, categories }: AutomationsRehearsed,
  format: BudgetFormat,
): z.input<typeof output>["ifApplied"] {
  return categories.map(({ categoryId: id, amount, projected }) => {
    const category = categoryIn(before, id);
    return {
      category: { id, name: category?.name ?? "" },
      budgeted: {
        now: money(category?.budgeted ?? 0, format),
        after: money(amount, format),
      },
      toApply: {
        category: id,
        currentAmount: exactAmount(category?.budgeted ?? 0),
        newAmount: exactAmount(amount),
      },
      short: projected > amount ? money(projected - amount, format) : null,
    };
  });
}

export const listBudgetAutomations = defineTool({
  name: "list_budget_automations",
  title: "List budget automations",
  description:
    "Lists the budget automations of each category (Actual's budget goals, or templates, an experimental feature), and what they would budget in a month. Use it to see what fills a category, and before each tool that creates, deletes or applies them. An automation doesn't run by itself: it budgets only when someone applies it to a month. Changes nothing.",
  input,
  output,
  hints: READS_ONLY,
  run: ({ month: asked, categories: wanted, tryNew }, { budget, today }) => {
    if (wanted !== undefined && tryNew !== undefined) {
      throw new ToolFailure(
        "invalid-request",
        "Give `categories` or `tryNew`, not both.",
      );
    }
    const month = asked ?? monthOf(today());
    return budget.read(async (open) => {
      const context = await readShown(open, month, today());
      const { categories: all, format } = context;
      const proposed =
        tryNew === undefined
          ? undefined
          : {
              categoryId: pick(all, tryNew.category, "category").id,
              terms: termsAsked(tryNew.automation, context),
            };
      const only =
        wanted === undefined
          ? proposed && [proposed.categoryId]
          : pickAll(all, wanted, "category", MAX_BUDGETED).map(({ id }) => id);
      const { shownInActual, categories } = await open.automations({
        month,
        ...(proposed === undefined ? {} : { proposed }),
      });
      const shown = categories.filter(
        ({ categoryId }) => only?.includes(categoryId) ?? true,
      );
      const appliable =
        wanted !== undefined &&
        shown.length === only?.length &&
        shown.every(({ problem }) => problem === null);
      // The last thing asked: the copy isn't the budget's after it.
      const rehearsed = appliable
        ? await open.rehearseAutomations({ month, categoryIds: only })
        : null;
      const describe = automationDescriber(context);
      return {
        currency: currencyOf(format),
        month,
        shownInActual,
        categories: shown.map(describe.all),
        ifApplied: rehearsed && describeRehearsed(rehearsed, format),
      };
    });
  },
});
