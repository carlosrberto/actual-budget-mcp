// What a tool is, and what it is given. A tool is plain data and one
// function: its schemas, its hints, and `run`, which reads the budget
// through `BudgetAccess` and returns plain data. It knows nothing of
// MCP, auth, people or how the budget is reached; the transport turns
// it into an MCP tool (src/transport/mcp-server.ts).

import type * as z from "zod";
import type { BudgetChanges, BudgetReader } from "../actual/index.js";

/** What a tool may do with an open budget: read it. Closing is not its job. */
export type BudgetView = Omit<BudgetReader, "close">;

/**
 * One person's budget, for the length of one read. `read` opens the
 * budget, runs `use` on it, and closes it, whatever `use` does; reads
 * from concurrent calls run one after another. Phase 4 puts a worker
 * process behind the same interface.
 */
export interface BudgetAccess {
  read<T>(use: (budget: BudgetView) => Promise<T>): Promise<T>;
}

/** What a tool that changes the budget may do with it: read it, and change it once. */
export type BudgetEdit = BudgetView & BudgetChanges;

/**
 * As `BudgetAccess`, and for one change; only a tool built with defineChange
 * gets it. What it reads with `read` is in a copy that can't be sent.
 */
export interface EditAccess extends BudgetAccess {
  edit<T>(use: (budget: BudgetEdit) => Promise<T>): Promise<T>;
}

/** What every tool's `run` is given. */
export interface ToolContext {
  readonly budget: BudgetAccess;
  /** The day it is, `YYYY-MM-DD`, in the server's time zone. */
  readonly today: () => string;
}

/**
 * The MCP tool annotations a tool declares (MCP spec 2025-11-25,
 * `ToolAnnotations`): hints to the client, never a guarantee to it.
 */
export interface ToolHints {
  readonly readOnlyHint: boolean;
  readonly destructiveHint: boolean;
  readonly idempotentHint: boolean;
  readonly openWorldHint: boolean;
}

/**
 * How a change is safe to ask for again, as a client does when an answer is
 * lost: here, and by mistake in another of the person's budgets (decision
 * 0036). Every tool that changes the budget says which (define-change.ts).
 *
 * - `request-key`: it adds something, and the call has one key, whatever it
 *   adds with it. A repeat finds what the first added. In another budget
 *   nothing could tell, so the key is refused there (used-keys.ts).
 * - `expected-state`: the call says what it expects to find, in these
 *   required arguments, and is refused if it isn't so. In another budget
 *   it is refused too, unless that one happens to have all of it (0038).
 *   One that only adds is so when what it adds to is saved whole (0046).
 * - `own-name`: it adds something that is known by its name, which these
 *   required arguments say, as a category in its group; or by all that it says,
 *   as a rule, which has no name (0052). A repeat finds it by that. In another
 *   budget it is added there too, unless that one lacks what it goes in: it is
 *   empty, and the answer says which budget (0051).
 */
export type SafeRepeat<Input> =
  | { readonly by: "request-key"; readonly key: (input: Input) => string }
  | {
      readonly by: "expected-state";
      readonly states: readonly (keyof Input & string)[];
    }
  | {
      readonly by: "own-name";
      readonly names: readonly (keyof Input & string)[];
    };

/** The same, as the registry holds it: its types erased. */
export type ErasedRepeat =
  | { readonly by: "request-key"; readonly key: (input: unknown) => string }
  | { readonly by: "expected-state"; readonly states: readonly string[] }
  | { readonly by: "own-name"; readonly names: readonly string[] };

/** A tool, as it is written: its input and output typed by its schemas. */
export interface ToolSpec<Input extends z.ZodType, Output extends z.ZodType> {
  /** The MCP tool name: lowercase words joined by `_`. */
  readonly name: string;
  readonly title: string;
  /** What the model reads to decide when to call it and how to read it. */
  readonly description: string;
  /** Unknown arguments must be refused: build it with `z.strictObject`. */
  readonly input: Input;
  readonly output: Output;
  readonly hints: ToolHints;
  run(input: z.output<Input>, context: ToolContext): Promise<z.input<Output>>;
}

/** A tool, as the registry holds it: its types erased. */
export interface Tool {
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly input: z.ZodType;
  readonly output: z.ZodType;
  readonly hints: ToolHints;
  /** Null only for a tool that changes nothing. */
  readonly repeat: ErasedRepeat | null;
  /**
   * Which budget a call is about, for the log: only the tools of someone
   * with several say it (several-budgets.ts).
   */
  readonly budgetId?: (input: unknown) => string;
  /** Takes input already parsed by `input`; the transport parses it. */
  run(input: unknown, context: ToolContext): Promise<unknown>;
}

/**
 * A tool's refusal or failure, as the client may see it: a short code
 * and a fixed message, never text from Actual, from the input or from
 * inside a budget: a model would take it for the server's own words. It may
 * have the budget's numbers, where the person must see them; someone with
 * several budgets is told what their own are called; and a name that matches
 * nothing is answered with the close ones, quoted (close-names.ts).
 */
export class ToolFailure extends Error {
  override readonly name = "ToolFailure";
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}
