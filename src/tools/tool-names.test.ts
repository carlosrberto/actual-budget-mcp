// Every registered tool is named by the rule of docs/tool-names.md
// (decision 0018), and its hints are the ones its verb has.

import { describe, expect, it } from "vitest";
import { silentLog } from "../log/index.js";
import { toolsFor } from "./index.js";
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
};

/** What is wrong with a tool's name, or with its hints for that name. */
function problems({ name, hints }: Pick<Tool, "name" | "hints">): string[] {
  if (!/^[a-z]+(_[a-z]+)+$/.test(name)) return ["not <verb>_<noun>"];
  const [verb = "", ...noun] = name.split("_");
  const rule = Object.hasOwn(VERBS, verb) ? VERBS[verb] : undefined;
  if (rule === undefined) return [`no such verb: ${verb}`];
  // The thing an update changes comes before the field, which may be plural.
  const thing = verb === "update" ? noun[0] : noun.at(-1);
  return [
    ...(thing?.endsWith("s") === rule.plural
      ? []
      : [rule.plural ? "a collection is plural" : "one thing is singular"]),
    ...(["readOnlyHint", "destructiveHint"] as const)
      .filter((hint) => hints[hint] !== rule.hints[hint])
      .map((hint) => `${hint} isn't what ${verb} has`),
  ];
}

/** Reads and changes alike. */
const ALL = toolsFor({
  budget: { edit: () => Promise.reject(new Error("not opened")) },
  log: silentLog,
});

it.each(ALL.map((tool) => [tool.name, tool] as const))(
  "%s follows the rule",
  (_, tool) => {
    expect(problems(tool)).toEqual([]);
  },
);

describe("the rule", () => {
  const named = (name: string, hints: VerbHints) =>
    problems({
      name,
      hints: { ...hints, idempotentHint: true, openWorldHint: false },
    });

  it.each([
    ["update_transaction", REPLACES],
    ["update_transaction_notes", REPLACES],
    ["delete_transaction", REPLACES],
    ["create_transaction", ADDS],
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
    ["update_transactions_category", REPLACES],
    ["delete_transaction", ADDS],
    ["delete_transaction", READS],
    ["update_transaction", ADDS],
    ["create_transaction", READS],
    ["list_accounts", ADDS],
  ])("refuses %s with %j", (name, hints) => {
    expect(named(name, hints)).not.toEqual([]);
  });
});
