// The person's rules, each with what it says in words. Reads only.
//
// Read in @actual-app/api 26.12.0 (loot-core's src/server/rules/app.ts and
// src/server/transactions/transaction-rules.ts, in dist/index.js):
// - `getRules()` answers them in the order they run (`rankRules`): by stage,
//   then from the least particular to the most, then by id. One that Actual
//   can't read is left out, and never runs (`makeRule`);
// - the ids of categories and payees that another took over are already
//   replaced by that one's (`migrateIds`);
// - a schedule's rule has an action that links it. `schedules` says which rule
//   is each one's too;
// - a deleted rule stays as a row marked `tombstone`.

import * as api from "@actual-app/api";
import { readCategoryGroups, readPayees } from "./categories.js";
import { budgetFormatFromPrefs } from "./format.js";
import { read, readPrefs, rowsData, runQuery } from "./query.js";
import { partsFrom, type StoredRule, scheduleIdOf } from "./rule-terms.js";
import { namedIn, type RuleNames, ruleText } from "./rule-text.js";
import type { Rule, ScheduleRef } from "./types.js";

/** A rule as Actual has it, and what it says. */
export interface KnownRule {
  readonly stored: StoredRule;
  readonly rule: Rule;
}

async function readNames(): Promise<RuleNames> {
  const groups = await readCategoryGroups();
  return {
    items: {
      payee: await readPayees(),
      account: await read(() => api.getAccounts()),
      category: groups.flatMap(({ categories }) => categories),
      "category group": groups,
    },
    format: budgetFormatFromPrefs(await readPrefs()),
  };
}

/** Each schedule by the id of its rule. */
async function readScheduleRules(): Promise<ReadonlyMap<string, ScheduleRef>> {
  const rows = rowsData(
    await read(() =>
      runQuery(api.q("schedules").select(["id", "name", "rule"])),
    ),
  );
  return new Map(
    rows.map(({ id, name, rule }) => [
      String(rule),
      { id: String(id), name: typeof name === "string" ? name : null },
    ]),
  );
}

export async function readKnownRules(): Promise<readonly KnownRule[]> {
  const all = (await read(() => api.getRules())) as readonly StoredRule[];
  const names = await readNames();
  const schedules = await readScheduleRules();
  return all.map((stored) => {
    const linked = scheduleIdOf(stored);
    const schedule =
      schedules.get(stored.id) ??
      (linked === null ? null : { id: linked, name: null });
    const parts = partsFrom(stored);
    return {
      stored,
      rule: {
        id: stored.id,
        text: ruleText(stored, names),
        parts,
        readOnly:
          schedule !== null
            ? "schedule"
            : parts === null
              ? "unsupported"
              : null,
        schedule,
        named: namedIn(stored, names),
      },
    };
  });
}

export const readRules = async (): Promise<readonly Rule[]> =>
  (await readKnownRules()).map(({ rule }) => rule);

/** Whether a rule with that id was there and was deleted. */
export async function ruleWasDeleted(id: string): Promise<boolean> {
  const rows = rowsData(
    await read(() =>
      runQuery(
        api.q("rules").filter({ id }).withDead().select(["id", "tombstone"]),
      ),
    ),
  );
  return rows.some((row) => row.tombstone === true);
}
