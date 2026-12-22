// Defines a tool that changes the budget. It differs from defineTool's in
// what it can reach: it is made for one person from their EditAccess,
// which a reading tool never sees, so a person without writes has no such
// tool at all (index.ts, `toolsFor`).
//
// It also keeps the audit: each change made is a `write` line in the log
// (docs/privacy.md), with the tool and the ids, whatever the tool does
// with the answer. A change that was refused changed nothing, and has
// only the `tool` line every call has.

import { createHash } from "node:crypto";
import type * as z from "zod";
import { isUuid } from "../actual/ids.js";
import type { BudgetChanges, Written } from "../actual/index.js";
import type { Log } from "../log/index.js";
import { defineTool, toToolFailure } from "./define-tool.js";
import type { BudgetEdit, EditAccess, Tool, ToolSpec } from "./types.js";

export interface ChangeDeps {
  readonly budget: EditAccess;
  /** The person's log: every line of it names them. */
  readonly log: Log;
}

/** What a change's `run` is given. */
export interface ChangeContext {
  readonly budget: EditAccess;
  readonly today: () => string;
}

export interface ChangeSpec<Input extends z.ZodType, Output extends z.ZodType>
  extends Omit<ToolSpec<Input, Output>, "run" | "hints"> {
  /** Whether it can replace or remove something that was there. */
  readonly destructive: boolean;
  /** Whether repeating the same call changes nothing more. */
  readonly idempotent: boolean;
  run(input: z.output<Input>, context: ChangeContext): Promise<z.input<Output>>;
}

/** A tool, once it is told whose budget it changes. */
export type ChangeTool = (deps: ChangeDeps) => Tool;

/**
 * An id as the log may have it. One that isn't a UUID, as an importer may
 * give, could be any text: its hash still finds the row, for whoever has
 * the budget.
 */
function loggable(ids: readonly string[]): string[] {
  return ids.map((id) =>
    isUuid(id) ? id : `sha256:${createHash("sha256").update(id).digest("hex")}`,
  );
}

/** The same changes, each leaving its line in the log. */
function audited(changes: BudgetChanges, tool: string, log: Log) {
  const audit = async (
    transactionId: string,
    change: Promise<Written>,
    madePayee: boolean,
  ): Promise<Written> => {
    try {
      const written = await change;
      const { payeeId } = written.transaction;
      if (written.changed) {
        const ids =
          madePayee && payeeId !== null
            ? [transactionId, payeeId]
            : [transactionId];
        log.write({
          level: "info",
          event: "write",
          tool,
          outcome: "ok",
          ids: loggable(ids),
        });
      }
      return written;
    } catch (thrown) {
      const { code } = toToolFailure(thrown);
      if (code === "write-unconfirmed") {
        log.write({
          level: "warn",
          event: "write",
          tool,
          outcome: "failed",
          code,
          ids: loggable([transactionId]),
        });
      }
      throw thrown;
    }
  };
  const all: BudgetChanges = {
    createTransaction: (asked) =>
      audit(
        asked.id,
        changes.createTransaction(asked),
        asked.payee !== null && "newName" in asked.payee,
      ),
    setCategory: (asked) =>
      audit(asked.transactionId, changes.setCategory(asked), false),
  };
  return all;
}

export function defineChange<Input extends z.ZodType, Output extends z.ZodType>(
  spec: ChangeSpec<Input, Output>,
): ChangeTool {
  const { destructive, idempotent, run, ...rest } = spec;
  return ({ budget, log }) => {
    const access: EditAccess = {
      edit: (use) =>
        budget.edit((open: BudgetEdit) =>
          use({ ...open, ...audited(open, spec.name, log) }),
        ),
    };
    return defineTool({
      ...rest,
      hints: {
        readOnlyHint: false,
        destructiveHint: destructive,
        idempotentHint: idempotent,
        openWorldHint: false,
      },
      run: (input, { today }) => run(input, { budget: access, today }),
    });
  };
}
