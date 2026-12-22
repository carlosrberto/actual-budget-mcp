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
import type {
  BudgetChanges,
  Linked,
  NewTransaction,
  Transaction,
  Written,
} from "../actual/index.js";
import type { Log, LogEntry } from "../log/index.js";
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
 * The id of a row Actual has, as the log may have it. One that isn't a
 * UUID, as an importer may give, could be any text: its hash still finds
 * the row, for whoever has the budget.
 */
function loggable(id: string): string {
  return isUuid(id)
    ? id
    : `sha256:${createHash("sha256").update(id).digest("hex")}`;
}

/**
 * The id a call asked for, when nobody knows whether a row has it: it
 * may be anything the client sent, so what isn't a UUID leaves only this
 * mark, not even a hash, which short text can be guessed back from.
 */
function loggableUnchecked(id: string): string {
  return isUuid(id) ? id : "not-a-uuid";
}

type Before = NonNullable<LogEntry["before"]>;

/** What a change made touched, for the log; null when it changed nothing. */
interface Touched {
  readonly ids: readonly string[];
  readonly before?: Before;
  readonly scheduleNotChecked?: Linked["scheduleNotChecked"];
}

/** The ids of what a transaction had, those `now` has too left out. */
function beforeOf(was: Transaction, now?: Transaction): Before {
  const lost = (field: "accountId" | "payeeId" | "categoryId") => {
    const id = was[field];
    return id === null || id === now?.[field] ? undefined : loggable(id);
  };
  const account = lost("accountId");
  const payee = lost("payeeId");
  const category = lost("categoryId");
  return {
    ...(account === undefined ? {} : { account }),
    ...(payee === undefined ? {} : { payee }),
    ...(category === undefined ? {} : { category }),
  };
}

const makesPayee = (payee: NewTransaction["payee"] | undefined): boolean =>
  payee !== undefined && payee !== null && "newName" in payee;

/** The row written, and the payee made for it if one was. */
function idsOf({ transaction }: Written, madePayee: boolean): string[] {
  const { id, payeeId } = transaction;
  return madePayee && payeeId !== null ? [id, payeeId] : [id];
}

/** The same changes, each leaving its line in the log. */
function audited(changes: BudgetChanges, tool: string, log: Log) {
  const audit = async <Result>(
    /** The rows asked for, should nobody know whether it was saved. */
    asked: readonly string[],
    change: Promise<Result>,
    touchedBy: (result: Result) => Touched | null,
  ): Promise<Result> => {
    try {
      const result = await change;
      const touched = touchedBy(result);
      if (touched !== null) {
        const { ids, before = {}, scheduleNotChecked = null } = touched;
        log.write({
          level: "info",
          event: "write",
          tool,
          outcome: "ok",
          ids: ids.map(loggable),
          ...(Object.keys(before).length === 0 ? {} : { before }),
          ...(scheduleNotChecked === null ? {} : { scheduleNotChecked }),
        });
      }
      return result;
    } catch (thrown) {
      const { code } = toToolFailure(thrown);
      if (code === "write-unconfirmed") {
        log.write({
          level: "warn",
          event: "write",
          tool,
          outcome: "failed",
          code,
          ids: asked.map(loggableUnchecked),
        });
      }
      throw thrown;
    }
  };
  const all: BudgetChanges = {
    createTransaction: (asked) =>
      audit([asked.id], changes.createTransaction(asked), (written) =>
        written.changed
          ? {
              ids: idsOf(written, makesPayee(asked.payee)),
              scheduleNotChecked: written.scheduleNotChecked,
            }
          : null,
      ),
    createTransfer: (asked) =>
      audit(
        [asked.fromId, asked.toId],
        changes.createTransfer(asked),
        (made) =>
          made.changed
            ? {
                ids: [made.from.id, made.to.id],
                scheduleNotChecked: made.scheduleNotChecked,
              }
            : null,
      ),
    setCategory: (asked) =>
      audit([asked.transactionId], changes.setCategory(asked), (written) =>
        written.changed ? { ids: idsOf(written, false) } : null,
      ),
    updateTransaction: (asked) =>
      audit(
        [asked.transactionId],
        changes.updateTransaction(asked),
        (written) =>
          written.changed
            ? {
                // One of that name already there was no change, and made none.
                ids: idsOf(
                  written,
                  makesPayee(asked.to.payee) &&
                    written.previous.payeeId !== written.transaction.payeeId,
                ),
                before: beforeOf(written.previous, written.transaction),
              }
            : null,
      ),
    deleteTransaction: (asked) =>
      audit(
        [asked.transactionId],
        changes.deleteTransaction(asked),
        ({ previous }) =>
          previous === null
            ? null
            : { ids: [previous.id], before: beforeOf(previous) },
      ),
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
