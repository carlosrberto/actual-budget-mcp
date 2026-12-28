// Turns a typed ToolSpec into a registry Tool, and makes every failure
// a ToolFailure on the way out: what the adapter refused keeps its code
// and fixed message (they name no URL, path or credential, by design
// of ActualError); anything else becomes one generic failure, so no
// unexpected message reaches the client.

import type * as z from "zod";
import { ActualError } from "../actual/errors.js";
import {
  type Tool,
  ToolFailure,
  type ToolHints,
  type ToolSpec,
} from "./types.js";

/** The hints of a tool that only reads the person's own budget. */
export const READS_ONLY: ToolHints = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

/** A tool that only reads; one that changes the budget is defineChange's. */
export function defineTool<Input extends z.ZodType, Output extends z.ZodType>(
  spec: ToolSpec<Input, Output>,
): Tool {
  return {
    ...spec,
    repeat: null,
    run: async (input, context) => {
      try {
        return await spec.run(input as z.output<Input>, context);
      } catch (thrown) {
        throw toToolFailure(thrown);
      }
    },
  };
}

export function toToolFailure(thrown: unknown): ToolFailure {
  if (thrown instanceof ToolFailure) return thrown;
  if (thrown instanceof ActualError) {
    return new ToolFailure(thrown.code, thrown.message);
  }
  return new ToolFailure("internal-error", "The tool failed unexpectedly.");
}
