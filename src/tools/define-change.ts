// Defines a tool that changes the budget. It differs from defineTool's in
// what it can reach: it is made for one person from their EditAccess,
// which a reading tool never sees, so a person without writes has no such
// tool at all (index.ts, `toolsFor`).
//
// It also keeps the audit: each change made is a `write` line in the log
// (docs/privacy.md), with the tool and the ids, whatever the tool does
// with the answer. A change that was refused changed nothing, and has
// only the `tool` line every call has. So that a refusal always means that,
// whatever fails once a change was made is `write-unconfirmed`.

import { createHash } from "node:crypto";
import type * as z from "zod";
import {
  type BudgetChanges,
  changeKind,
  changesThrough,
} from "../actual/change-kinds/index.js";
import type { TouchedBefore } from "../actual/change-kinds/kind.js";
import { ActualError } from "../actual/errors.js";
import { isUuid } from "../actual/ids.js";
import type { Log, LogEntry } from "../log/index.js";
import { defineTool, toToolFailure } from "./define-tool.js";
import type {
  BudgetEdit,
  EditAccess,
  ErasedRepeat,
  SafeRepeat,
  Tool,
  ToolSpec,
} from "./types.js";

/**
 * Said in each change's description, as a client may not read the server's
 * instructions: what the person asked for isn't yet a yes to what a model
 * understood.
 */
export const ON_YES =
  "Only when the person asks: show them what will change, then wait for their yes.";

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
  /** Why the same call again, in whichever budget, doesn't add it twice. */
  readonly repeat: SafeRepeat<z.output<Input>>;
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

function loggableBefore(before: TouchedBefore): Before {
  const { account, payee, category, schedule } = before;
  // By name: what the log has no field for is left out of it.
  return {
    ...(account === undefined ? {} : { account: loggable(account) }),
    ...(payee === undefined ? {} : { payee: loggable(payee) }),
    ...(category === undefined ? {} : { category: loggable(category) }),
    ...(schedule === undefined ? {} : { schedule: loggable(schedule) }),
  };
}

/** The same changes, each leaving its line in the log, and said to `onMade`. */
function audited(
  changes: BudgetChanges,
  tool: string,
  log: Log,
  onMade: () => void,
): BudgetChanges {
  return changesThrough(async (method, asked) => {
    const kind = changeKind(method);
    try {
      const result = await changes[method](asked);
      onMade();
      const touched = kind.touched(result, asked);
      if (touched !== null) {
        const { ids, before = {} } = touched;
        const { scheduleNotChecked = null, rulesNotUsed = null } = touched;
        log.write({
          level: "info",
          event: "write",
          tool,
          outcome: "ok",
          ids: ids.map(loggable),
          ...(Object.keys(before).length === 0
            ? {}
            : { before: loggableBefore(before) }),
          ...(scheduleNotChecked === null ? {} : { scheduleNotChecked }),
          ...(rulesNotUsed === null ? {} : { rulesNotUsed }),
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
          ids: kind.idsAsked(asked).map(loggableUnchecked),
        });
      }
      throw thrown;
    }
  });
}

/**
 * What failed after a change was made, or after the first of several: not a
 * refusal, as those say that nothing was changed. The code it had is said
 * too: codes are fixed words.
 */
function afterAChange(thrown: unknown): ActualError {
  const { code } = toToolFailure(thrown);
  return new ActualError("write-unconfirmed", {
    ...(code === "write-unconfirmed"
      ? {}
      : { reason: `What came after the change failed: ${code}.` }),
  });
}

export function defineChange<Input extends z.ZodType, Output extends z.ZodType>(
  spec: ChangeSpec<Input, Output>,
): ChangeTool {
  const { destructive, idempotent, repeat, run, ...rest } = spec;
  return ({ budget, log }) => {
    const accessOf = (onMade: () => void): EditAccess => ({
      read: (use) => budget.read(use),
      edit: (use) =>
        budget.edit((open: BudgetEdit) =>
          use({ ...open, ...audited(open, spec.name, log, onMade) }),
        ),
    });
    const tool = defineTool({
      ...rest,
      hints: {
        readOnlyHint: false,
        destructiveHint: destructive,
        idempotentHint: idempotent,
        openWorldHint: false,
      },
      async run(input, { today }) {
        let made = false;
        const access = accessOf(() => {
          made = true;
        });
        try {
          return await run(input, { budget: access, today });
        } catch (thrown) {
          throw made ? afterAChange(thrown) : thrown;
        }
      },
    });
    // `key` is given what `input` parsed, as `run` is.
    return { ...tool, repeat: repeat as ErasedRepeat };
  };
}
