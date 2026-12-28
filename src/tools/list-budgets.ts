// list_budgets: the person's budgets, by the names the other tools take,
// and which can be changed. Only for someone with several (decision 0036).
// It opens none of them.

import * as z from "zod";
import { defineTool, READS_ONLY } from "./define-tool.js";
import type { Tool } from "./types.js";

export interface BudgetToList {
  readonly name: string;
  /** Whether its tools that make changes work. */
  readonly writes: boolean;
}

const output = z.strictObject({
  budgets: z.array(
    z.strictObject({
      name: z.string().describe("What the other tools take as `budget`."),
      canChange: z
        .boolean()
        .describe("Whether the tools that change a budget may change it."),
    }),
  ),
});

export function listBudgets(budgets: readonly BudgetToList[]): Tool {
  return defineTool({
    name: "list_budgets",
    title: "List budgets",
    description:
      "Lists the person's budgets: the name every other tool takes as `budget`, and whether each can be changed or only read.",
    input: z.strictObject({}),
    output,
    hints: READS_ONLY,
    run: async () => ({
      budgets: budgets.map(({ name, writes }) => ({ name, canChange: writes })),
    }),
  });
}
