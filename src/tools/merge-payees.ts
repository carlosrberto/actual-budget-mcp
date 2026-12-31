// merge_payees: gives all that some payees have to another, and deletes them
// (decision 0053). The call says how many transactions will move, and the
// adapter refuses it if it isn't so (src/actual/merge-rules.ts).

import * as z from "zod";
import type { DeletedPayee, Payee, PayeeUse } from "../actual/index.js";
import { MAX_MERGED } from "../actual/merge-rules.js";
import { defineChange, ON_YES } from "./define-change.js";
import {
  matching,
  type Named,
  namedInput,
  namedSchema,
  pick,
  severalInput,
} from "./named.js";
import { describeRuleLines, ruleLinesSchema } from "./rule-line.js";
import { ToolFailure } from "./types.js";

/** The most rules an answer lists. */
const MAX_LISTED = 20;

const input = z.strictObject({
  keep: namedInput("payee").describe(
    "The payee to keep, by id or exact name. It takes what the others have. Payees with the same name need their ids.",
  ),
  merge: severalInput().describe(
    `The payees to merge into it, which are then deleted: one, or a list of up to ${MAX_MERGED}, by id or exact name.`,
  ),
  transactionCount: z
    .int()
    .min(0)
    .describe(
      "How many transactions will move: `totals.count` of search_transactions with these payees as `payee`, and no other filter. If it isn't so by now, nothing is changed.",
    ),
});

const useFields = {
  favorite: z.boolean().describe("Whether it is a favorite in Actual."),
  learnsCategories: z
    .boolean()
    .describe(
      "Whether Actual makes rules from how the person categorizes it there.",
    ),
  locations: z.int().describe("How many places Actual has saved for it."),
};

const output = z.strictObject({
  changed: z
    .boolean()
    .describe(
      "False when all of them were gone already, and nothing was done: an earlier call merged them, or someone merged or deleted them, maybe not into this one. Actual doesn't say which.",
    ),
  kept: namedSchema.extend({
    transactions: z.int().describe("What it has now, each part of a split."),
    ...useFields,
  }),
  merged: z
    .array(
      namedSchema.extend({
        transactions: z
          .int()
          .describe("How many moved, each part of a split counted."),
        splits: z
          .int()
          .describe(
            "Splits whose whole had this payee, which moved too, whatever payee their parts have.",
          ),
        ...useFields,
      }),
    )
    .describe(
      "Those merged, as they were; empty when nothing was done. Of these, being a favorite, learning categories and the places are lost: the kept one stays as it was in all three.",
    ),
  rules: z
    .int()
    .describe("How many rules named one of them, and name the kept one now."),
  schedules: z.int().describe("The same, of schedules."),
  disagreeing: ruleLinesSchema.describe(
    `Rules that set different things on the same transactions, now that their payees are one, up to ${MAX_LISTED}: only one of them counts, and nobody chose which. Those whose conditions only overlap aren't looked for. Show them to the person, and change or delete one with their yes.`,
  ),
  disagreeingCount: z.int().describe("How many those are, listed or not."),
});

/**
 * The payees to merge, each once. By now a repeat finds them only among the
 * deleted ones; of several there with one name, any is as gone as the others.
 */
async function pickToMerge(
  payees: readonly Payee[],
  readDeleted: (names: readonly string[]) => Promise<readonly DeletedPayee[]>,
  wanted: string | readonly string[],
): Promise<readonly Named[]> {
  const names = typeof wanted === "string" ? [wanted] : wanted;
  if (names.length === 0 || names.length > MAX_MERGED || names.includes("")) {
    throw new ToolFailure(
      "invalid-request",
      `Give one payee to merge, or a list of 1 to ${MAX_MERGED}, by id or exact name.`,
    );
  }
  const deleted = await readDeleted(
    names.filter((name) => matching(payees, name).length === 0),
  );
  const found = names.map((name) => {
    const [gone] =
      matching(payees, name).length === 0 ? matching(deleted, name) : [];
    return gone ?? pick(payees, name, "payee");
  });
  return [...new Map(found.map((item) => [item.id, item])).values()];
}

const describeUse = ({ favorite, learnsCategories, locations }: PayeeUse) => ({
  favorite,
  learnsCategories,
  locations,
});

export const mergePayees = defineChange({
  name: "merge_payees",
  title: "Merge payees",
  description: `Merges payees that are the same one written in several ways: all their transactions, past ones too, and the rules and schedules that name them go to the one kept, and the others are deleted. It can't be undone: nothing says afterwards which transactions were whose. ${ON_YES} Show them the payees' names, which one stays, and how many transactions will move, from search_transactions. Never merge because names look alike: the person says which are the same. Payees that stand for an account can't be merged. A bank that writes an old name makes that payee again: offer create_rule, with an \`importedPayee\` condition for it, the kept one as \`set-payee\`, and stage \`pre\`.`,
  input,
  output,
  destructive: true,
  idempotent: true,
  repeat: { by: "expected-state", states: ["transactionCount"] },
  run: ({ keep, merge, transactionCount }, { budget }) =>
    budget.edit(async (open) => {
      const payees = await open.payees();
      const kept = pick(payees, keep, "payee");
      const merging = await pickToMerge(
        payees,
        (names) => open.deletedPayees(names),
        merge,
      );
      const done = await open.mergePayees({
        keepId: kept.id,
        mergeIds: merging.map(({ id }) => id),
        transactionCount,
      });
      const nameOf = new Map(merging.map(({ id, name }) => [id, name]));
      return {
        changed: done.changed,
        kept: {
          id: kept.id,
          name: kept.name,
          transactions: done.kept.transactions,
          ...describeUse(done.kept),
        },
        merged: done.merged.map((use) => ({
          id: use.id,
          name: nameOf.get(use.id) ?? "",
          transactions: use.transactions,
          splits: use.splits,
          ...describeUse(use),
        })),
        rules: done.rules,
        schedules: done.schedules,
        disagreeing: describeRuleLines(done.disagreeing.slice(0, MAX_LISTED)),
        disagreeingCount: done.disagreeing.length,
      };
    }),
});
