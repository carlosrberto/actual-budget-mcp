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
// - making a transfer's other side, Actual runs the rules on it as well,
//   and gives both sides the schedule found (`addTransfer`,
//   src/server/transactions/transfer.ts);
// - a rule that splits a transaction clears its payee (`splitTransaction`,
//   src/shared/transactions.ts), and the rules after it see it so: a
//   schedule's rule, which names the payee, no longer matches.
//
// How the rules are run is rules-run.ts, and what else is taken from them
// rule-fill.ts.

import * as api from "@actual-app/api";
import type { NewRow } from "./new-rows.js";
import { idOrNull, read, rowsData } from "./query.js";
import type { RuleOutcome } from "./rule-fill.js";
import { openRules, type PersonRules, type ReadPayees } from "./rules-run.js";
import type {
  FoundSchedule,
  ScheduleNotChecked,
  ScheduleRef,
} from "./types.js";

type Library = Awaited<ReturnType<typeof api.init>>;

/** The schedule the rules named for a row, or why it couldn't be looked for. */
export function scheduleFrom(outcome: RuleOutcome): FoundSchedule {
  if ("notRun" in outcome) {
    return { scheduleId: null, notChecked: outcome.notRun };
  }
  const { schedule, subtransactions } = outcome.ruled;
  const scheduleId = idOrNull(schedule);
  // Split by a rule, which may have hidden it from its schedule's.
  const hidden = scheduleId === null && subtransactions !== undefined;
  return { scheduleId, notChecked: hidden ? "split" : null };
}

/**
 * The schedule the person's rules name for one of these rows, the first
 * that has one. Saves nothing: fails if the rules did. Rules that fail
 * cost the link, not the transaction.
 */
export async function findSchedule(
  library: Library,
  rows: readonly NewRow[],
  readPayees: ReadPayees,
): Promise<FoundSchedule> {
  const rules = await openRules(library, readPayees);
  const found = await firstSchedule(rules, rows);
  await rules.checkMadeNoPayee();
  return found;
}

/**
 * Why a schedule can't be looked for, for rows that are saved already. The
 * rules may leave a payee in the copy: nothing may be sent from it after.
 */
export async function whyNotChecked(
  library: Library,
  rows: readonly NewRow[],
  readPayees: ReadPayees,
): Promise<ScheduleNotChecked | null> {
  const rules = await openRules(library, readPayees);
  const { notChecked } = await firstSchedule(rules, rows);
  return (await rules.madePayee()) ? "may-make-payee" : notChecked;
}

async function firstSchedule(
  rules: PersonRules,
  rows: readonly NewRow[],
): Promise<FoundSchedule> {
  let notChecked: ScheduleNotChecked | null = null;
  // Nothing to find, whatever the rules would do.
  if (!rules.linkSchedules) return { scheduleId: null, notChecked };
  // A transfer's other side may have the schedule the first couldn't show.
  for (const row of rows) {
    const found = scheduleFrom(await rules.run(row));
    if (found.scheduleId !== null) return found;
    notChecked ??= found.notChecked;
  }
  return { scheduleId: null, notChecked };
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
