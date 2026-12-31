// Runs the person's rules over a row to be added, which saves nothing:
// what they would do with it, for whoever takes a part of that
// (schedule-link.ts, rule-fill.ts).
//
// Read in @actual-app/api 26.12.0 (loot-core, in dist/index.js), and
// relied on here:
// - `rules-run` (`runRules`, src/server/transactions/transaction-rules.ts)
//   answers the row as the rules leave it, each rule seeing what those
//   before it did. The rules of completed schedules are left out;
// - it saves nothing but, in one case, a payee: when a rule sets the payee
//   by a name that no payee has (`resolvePayeeNameForRules`). The next sync
//   would send that one too, so no rule is run when one may do it;
// - a formula that fails leaves its field as it was, and its error, which
//   may quote the budget, in the row's `_ruleErrors` (src/server/rules/
//   action.ts): nobody here reads that field.

import * as api from "@actual-app/api";
import { ActualError } from "./errors.js";
import { isPlain } from "./ids.js";
import type { NewRow } from "./new-rows.js";
import { read } from "./query.js";
import type { Payee, RuleOutcome } from "./types.js";

type Library = Awaited<ReturnType<typeof api.init>>;

/** What of a rule's action says whether it can make a payee. */
interface RuleAction {
  readonly op?: unknown;
  readonly field?: unknown;
  readonly value?: unknown;
  readonly options?: {
    readonly template?: unknown;
    readonly formula?: unknown;
  } | null;
}

/** Whether running these actions may make a payee: one set by a name nobody has, or by one computed. */
export function mayMakePayee(
  actions: readonly RuleAction[],
  payees: readonly Pick<Payee, "name" | "transferAccountId">[],
): boolean {
  // As Actual looks one up (`getPayeeByName`): in lower case, spaces and
  // all. An account's own payee is stored without a name, so isn't found.
  const names = new Set(
    payees
      .filter(({ transferAccountId }) => transferAccountId === null)
      .map(({ name }) => name.toLowerCase()),
  );
  return actions.some(({ op, field, value, options }) => {
    if (op !== "set" || field !== "payee_name") return false;
    if (options?.template || options?.formula) return true;
    return typeof value !== "string" || !names.has(value.toLowerCase());
  });
}

export type ReadPayees = () => Promise<readonly Payee[]>;

/**
 * The person's rules, read once, to run over one row or several. Payees are
 * read around each run, so one made between two runs, for the next row, isn't
 * taken for one the rules made.
 */
export interface PersonRules {
  /** Whether any links a schedule: without one there is none to find. */
  readonly linkSchedules: boolean;
  run(row: NewRow): Promise<RuleOutcome>;
  /** Whether any run so far left a payee in the copy, also if it failed. */
  madePayee(): boolean;
  /** Throws if they did: the next sync would send that payee too. */
  checkMadeNoPayee(): void;
}

export async function openRules(
  library: Library,
  readPayees: ReadPayees,
): Promise<PersonRules> {
  const rules = await read(() => api.getRules());
  const actions: readonly RuleAction[] = rules.flatMap((rule) => rule.actions);
  const linkSchedules = actions.some(({ op }) => op === "link-schedule");
  let made = false;

  async function runOver(row: NewRow): Promise<RuleOutcome> {
    // A rule with a balance in it adds up the account's transactions but this
    // one, both found by their ids as they are (ids.ts).
    if (![row.id, row.account].every((id) => isPlain(String(id)))) {
      return { notRun: "failed" };
    }
    try {
      // Without notes, null, as the app gives it. A new object: the row
      // sent must stay as asked.
      const transaction = { notes: null, ...row } as never;
      return {
        ruled: { ...(await library.send("rules-run", { transaction })) },
      };
    } catch {
      // What was thrown may quote the budget: only that it failed is kept.
      return { notRun: "failed" };
    }
  }

  return {
    linkSchedules,
    async run(row) {
      const before = await readPayees();
      if (mayMakePayee(actions, before)) return { notRun: "may-make-payee" };
      const outcome = await runOver(row);
      // Also after a failure: a rule may have made one before another failed.
      if ((await readPayees()).length !== before.length) made = true;
      return outcome;
    },
    madePayee: () => made,
    checkMadeNoPayee() {
      if (!made) return;
      // With a schedule to look for, they are run whatever the call says.
      const hint = linkSchedules
        ? ""
        : " With `applyRules: false` it is added without them.";
      throw new ActualError("actual-error", {
        reason: `The budget's rules made a payee: nothing was sent.${hint}`,
      });
    },
  };
}
