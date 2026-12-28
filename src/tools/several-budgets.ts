// The tools of someone with several budgets (decision 0036): those each
// budget has anyway, as one list in which every tool also takes `budget`,
// the name of the one it is about, and says it in its answer. This is the
// only place that knows of several: a tool is written for one budget, and
// gets the rest here.
//
// - Each budget brings tools and a context of its own, which reach that
//   budget alone. A call runs those of the budget it names, so there is
//   nothing it could mix.
// - A call that names none, or one the person doesn't have (any more), is
//   refused with the names there are: never a default, never a guess.
// - A tool that adds something says where its request key is (`repeat`), and
//   that key is refused in another budget.
// - A tool that only some budgets have is one that changes them: for the
//   others it is refused before anything is opened.

import * as z from "zod";
import { ActualError } from "../actual/errors.js";
import { toToolFailure } from "./define-tool.js";
import { listBudgets } from "./list-budgets.js";
import { type Tool, type ToolContext, ToolFailure } from "./types.js";
import type { UsedKeys } from "./used-keys.js";

/** One of the person's budgets, and what reaches it alone. */
export interface BudgetTools {
  /** What the log calls it. */
  readonly id: string;
  /** What the person calls it; unique among theirs. */
  readonly name: string;
  readonly writes: boolean;
  readonly tools: readonly Tool[];
  readonly context: ToolContext;
}

/** The field each tool's input and output gets: no tool has one of its own. */
const FIELD = "budget";

function withBudgetField(schema: z.ZodType, field: z.ZodType): z.ZodType {
  if (!(schema instanceof z.ZodObject) || FIELD in schema.shape) {
    throw new Error(`A tool's schema must be an object without "${FIELD}"`);
  }
  // `safeExtend` keeps the object's own refinements, and that it is strict.
  return schema.safeExtend({ [FIELD]: field });
}

/**
 * The names, however a call's letters are put together: they are kept as NFC
 * (budget-names.ts), and a client may send the same letters as NFD.
 */
const oneOf = (names: readonly string[]) =>
  z.preprocess(
    (name) => (typeof name === "string" ? name.normalize("NFC") : name),
    z.enum(names, { error: () => whichBudget(names) }),
  );

const quoted = (name: string) => JSON.stringify(name);

/** What a call that names no budget of theirs is told. */
function whichBudget(names: readonly string[]): string {
  return `Say which budget, by its exact name: ${names.map(quoted).join(", ")}. If the person didn't say which, ask.`;
}

/** The failures of the line of reads, which all the budgets share. */
const OF_THE_LINE = new Set(["busy", "timeout"]);

function failureIn(name: string, thrown: unknown): ToolFailure {
  const { code, message } = toToolFailure(thrown);
  const line = OF_THE_LINE.has(code)
    ? " All the person's budgets are read one at a time."
    : "";
  return new ToolFailure(code, `${message}${line} (Budget: ${quoted(name)}.)`);
}

/** The tools of someone with these budgets, `list_budgets` first. */
export function toolsOfSeveral(
  budgets: readonly BudgetTools[],
  keys: UsedKeys,
): readonly Tool[] {
  const names = budgets.map(({ name }) => name);
  const field = oneOf(names).describe(
    "Which of the person's budgets, by its exact name.",
  );
  const answered = z.string().describe("The budget this is about.");

  /** The schema took only these names, but this isn't the place to trust it. */
  const named = (input: unknown): BudgetTools => {
    const name = (input as { [FIELD]?: unknown })[FIELD];
    const budget = budgets.find((one) => one.name === name);
    if (budget === undefined) {
      throw new ToolFailure("unknown-budget", whichBudget(names));
    }
    return budget;
  };

  const overAll = (tool: Tool): Tool => ({
    ...tool,
    input: withBudgetField(tool.input, field),
    output: withBudgetField(tool.output, answered),
    budgetId: (input) => named(input).id,
    async run(input) {
      const { id, name, tools, context } = named(input);
      const { [FIELD]: _, ...asked } = input as Record<string, unknown>;
      try {
        const own = tools.find((one) => one.name === tool.name);
        if (own === undefined) throw new ActualError("writes-off");
        const run = () => own.run(asked, context);
        const { repeat } = tool;
        const answer = await (repeat?.by === "request-key"
          ? keys.use(repeat.key(asked), id, run)
          : run());
        return { [FIELD]: name, ...(answer as object) };
      } catch (thrown) {
        throw failureIn(name, thrown);
      }
    },
  });

  const offered = new Map<string, Tool>();
  for (const tool of budgets.flatMap(({ tools }) => tools)) {
    if (!tool.hints.readOnlyHint && tool.repeat === null) {
      throw new Error("A tool that changes a budget must say its repeat");
    }
    if (!offered.has(tool.name)) offered.set(tool.name, overAll(tool));
  }
  return [listBudgets(budgets), ...offered.values()];
}
