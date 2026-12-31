// Every registered tool is named by the rule of docs/tool-names.md
// (decision 0018), and its hints are the ones its verb has.

import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { silentLog } from "../log/index.js";
import { toolsFor } from "./index.js";
import { listBudgets } from "./list-budgets.js";
import type { Tool, ToolHints } from "./types.js";

type VerbHints = Pick<ToolHints, "readOnlyHint" | "destructiveHint">;

const READS: VerbHints = { readOnlyHint: true, destructiveHint: false };
const ADDS: VerbHints = { readOnlyHint: false, destructiveHint: false };
const REPLACES: VerbHints = { readOnlyHint: false, destructiveHint: true };

/** Each verb, whether its noun is a collection, and its hints. */
const VERBS: Readonly<Record<string, { plural: boolean; hints: VerbHints }>> = {
  list: { plural: true, hints: READS },
  search: { plural: true, hints: READS },
  get: { plural: false, hints: READS },
  create: { plural: false, hints: ADDS },
  update: { plural: false, hints: REPLACES },
  delete: { plural: false, hints: REPLACES },
  reconcile: { plural: false, hints: REPLACES },
  move: { plural: false, hints: REPLACES },
  apply: { plural: true, hints: REPLACES },
  merge: { plural: true, hints: REPLACES },
};

/** Words whose last letter misleads; add one when a name needs it. */
const PLURAL_WITHOUT_S = ["people"];
const SINGULAR_WITH_S = ["status"];

function isPlural(word: string): boolean {
  if (PLURAL_WITHOUT_S.includes(word)) return true;
  return word.endsWith("s") && !SINGULAR_WITH_S.includes(word);
}

/** What is wrong with a tool's name, or with its hints for that name. */
function problems({ name, hints }: Pick<Tool, "name" | "hints">): string[] {
  if (!/^[a-z]+(_[a-z]+)+$/.test(name)) return ["not <verb>_<noun>"];
  const [verb = "", ...noun] = name.split("_");
  const rule = Object.hasOwn(VERBS, verb) ? VERBS[verb] : undefined;
  if (rule === undefined) return [`no such verb: ${verb}`];
  // The thing an update changes comes before the field, which may be plural.
  const thing = (verb === "update" ? noun[0] : noun.at(-1)) ?? "";
  // One field of several things at once (decision 0033): only with the field.
  // Adding several, all or none (decision 0039): either.
  const several = (verb === "update" && noun.length > 1) || verb === "create";
  return [
    ...(several || isPlural(thing) === rule.plural
      ? []
      : [rule.plural ? "a collection is plural" : "one thing is singular"]),
    ...(["readOnlyHint", "destructiveHint"] as const)
      .filter((hint) => hints[hint] !== rule.hints[hint])
      .map((hint) => `${hint} isn't what ${verb} has`),
  ];
}

/** Reads and changes alike, and the one for several budgets. */
const ALL = [
  listBudgets([]),
  ...toolsFor({
    budget: {
      read: () => Promise.reject(new Error("not opened")),
      edit: () => Promise.reject(new Error("not opened")),
    },
    log: silentLog,
  }),
];

it.each(ALL.map((tool) => [tool.name, tool] as const))(
  "%s follows the rule",
  (_, tool) => {
    expect(problems(tool)).toEqual([]);
    const module = `./${tool.name.replaceAll("_", "-")}.ts`;
    expect(existsSync(new URL(module, import.meta.url)), module).toBe(true);
  },
);

describe("the rule", () => {
  const named = (name: string, hints: VerbHints) =>
    problems({
      name,
      hints: { ...hints, idempotentHint: true, openWorldHint: false },
    });

  it.each([
    ["get_status", READS],
    ["list_people", READS],
    ["update_transaction", REPLACES],
    ["update_transaction_notes", REPLACES],
    ["update_transactions_cleared", REPLACES],
    ["delete_transaction", REPLACES],
    ["create_transaction", ADDS],
    ["create_statement_transactions", ADDS],
    ["reconcile_account", REPLACES],
    ["update_budget_month_amounts", REPLACES],
    ["move_budgeted_amount", REPLACES],
    ["apply_budget_automations", REPLACES],
    ["merge_payees", REPLACES],
  ])("takes %s", (name, hints) => {
    expect(named(name, hints)).toEqual([]);
  });

  it.each([
    ["net_worth", READS],
    ["set_cleared", REPLACES],
    ["categorize_transaction", REPLACES],
    ["constructor_thing", READS],
    ["list", READS],
    ["listAccounts", READS],
    ["list_account", READS],
    ["get_accounts", READS],
    ["delete_transactions", REPLACES],
    ["update_transactions", REPLACES],
    ["update_transactions_cleared", ADDS],
    ["delete_transaction", ADDS],
    ["delete_transaction", READS],
    ["update_transaction", ADDS],
    ["create_transaction", READS],
    ["create_statement_transactions", REPLACES],
    ["list_accounts", ADDS],
    ["reconcile_accounts", REPLACES],
    ["reconcile_account", ADDS],
    ["reconcile_account", READS],
    ["move_budgeted_amounts", REPLACES],
    ["move_budgeted_amount", ADDS],
    ["move_budgeted_amount", READS],
    ["apply_budget_automation", REPLACES],
    ["apply_budget_automations", ADDS],
    ["merge_payee", REPLACES],
    ["merge_payees", ADDS],
  ])("refuses %s with %j", (name, hints) => {
    expect(named(name, hints)).not.toEqual([]);
  });
});
