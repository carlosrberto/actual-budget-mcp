// The schedule a new transaction pays. Actual knows that a scheduled
// payment was made only by a transaction linked to its schedule: without
// the link, one that posts by itself adds the payment again (decision
// 0030).
//
// Read in @actual-app/api 26.12.0 (loot-core, in dist/index.js), and
// relied on here:
// - a schedule is a rule with a `link-schedule` action, whose conditions
//   are its payee, account, amount and day
//   (src/server/schedules/app.ts); the app runs the rules over a
//   transaction being typed in with `rules-run`, and fills the empty
//   `schedule` from what comes back (desktop-client's
//   TransactionList.tsx, `onApplyRules`, and
//   transactions/table/utils.ts, `shouldApplyRuleChange`);
// - `rules-run` (`runRules`, src/server/transactions/transaction-rules.ts)
//   saves nothing but, in one case, a payee: when a rule sets the payee by
//   a name that no payee has (`resolvePayeeNameForRules`). The next sync
//   would send that one too, so the rules aren't run when one may do it;
// - making a transfer's other side, Actual runs the rules on it as well,
//   and gives both sides the schedule found (`addTransfer`,
//   src/server/transactions/transfer.ts);
// - rules of completed schedules are left out (`runRules`);
// - a rule that splits a transaction clears its payee (`splitTransaction`,
//   src/shared/transactions.ts), and the rules after it see it so: a
//   schedule's rule, which names the payee, no longer matches.
//
// Everything else the rules would do is left out (0019).

import * as api from "@actual-app/api";
import { ActualError } from "./errors.js";
import type { NewRow } from "./new-rows.js";
import { idOrNull, read, rowsData } from "./query.js";
import type { Payee, ScheduleRef } from "./types.js";

type Library = Awaited<ReturnType<typeof api.init>>;

/**
 * The schedule found, if any. `checked` is false when the rules weren't
 * run, as one may make a payee, or failed, or split the transaction before
 * a schedule was found.
 */
export interface FoundSchedule {
  readonly scheduleId: string | null;
  readonly checked: boolean;
}

const NOT_CHECKED: FoundSchedule = { scheduleId: null, checked: false };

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

/** Whether the person's rules can be run without making a payee. */
export async function mayRunRules(payees: readonly Payee[]): Promise<boolean> {
  const rules = await read(() => api.getRules());
  return !mayMakePayee(
    rules.flatMap(({ actions }) => actions),
    payees,
  );
}

/**
 * The schedule the person's rules name for one of these rows, the first
 * that has one. Saves nothing: fails if the rules did. Rules that fail
 * cost the link, not the transaction.
 */
export async function findSchedule(
  library: Library,
  rows: readonly NewRow[],
  readPayees: () => Promise<readonly Payee[]>,
): Promise<FoundSchedule> {
  const payees = await readPayees();
  if (!(await mayRunRules(payees))) return NOT_CHECKED;
  // Also after a failure: a rule may have made one before another failed.
  const found = await firstSchedule(library, rows).catch(() => NOT_CHECKED);
  if ((await readPayees()).length !== payees.length) {
    throw new ActualError("actual-error", {
      reason: "The budget's rules made a payee: nothing was sent.",
    });
  }
  return found;
}

async function firstSchedule(
  library: Library,
  rows: readonly NewRow[],
): Promise<FoundSchedule> {
  for (const row of rows) {
    const ruled: {
      readonly schedule?: unknown;
      readonly subtransactions?: unknown;
    } = await library.send(
      "rules-run",
      // Without notes, null, as the app gives it. A new object: the row
      // sent must stay as asked.
      { transaction: { notes: null, ...row } as never },
    );
    const scheduleId = idOrNull(ruled.schedule);
    if (scheduleId !== null) return { scheduleId, checked: true };
    // Split by a rule, which may have hidden it from its schedule's.
    if (ruled.subtransactions !== undefined) return NOT_CHECKED;
  }
  return { scheduleId: null, checked: true };
}

/** The schedule a stored transaction is linked to. */
export async function readScheduleOf(id: string): Promise<ScheduleRef | null> {
  const [row] = rowsData(
    await read(() =>
      api.aqlQuery(
        api
          .q("transactions")
          .filter({ id })
          .select(["schedule", { schedule_name: "schedule.name" }])
          .options({ splits: "all" }),
      ),
    ),
  );
  const scheduleId = idOrNull(row?.schedule);
  return scheduleId === null
    ? null
    : { id: scheduleId, name: idOrNull(row?.schedule_name) };
}
