// What the person's rules in Actual may do for something added, and what the
// answer says they did: fields by name, never what a rule says (decision
// 0037).

import * as z from "zod";
import type { RulesReport } from "../actual/index.js";

export const applyRulesInput = z
  .boolean()
  .default(true)
  .describe(
    "Whether the person's rules in Actual fill in a category or notes left out. False only if the person wants them left empty; the schedule it pays is still linked.",
  );

export const rulesAppliedOutput = {
  filledByRules: z
    .array(z.enum(["category", "notes"]))
    .optional()
    .describe(
      "Only when the person's rules filled in something left out: what. Tell the person.",
    ),
  leftOutOfRules: z
    .array(
      z.enum([
        "account",
        "date",
        "amount",
        "payee",
        "category",
        "notes",
        "cleared",
      ]),
    )
    .optional()
    .describe(
      "Only when the rules would have changed these too: they weren't, so `transaction` has them as asked.",
    ),
  rulesNotUsed: z
    .enum(["may-make-payee", "failed", "split", "delete", "transfer"])
    .optional()
    .describe(
      "Only when nothing was filled in from the rules, and why: one of them may make a payee, they failed, or they would split the transaction, delete it or make it a transfer.",
    ),
};

export function rulesApplied(rules: RulesReport | undefined) {
  if (rules === undefined) return {};
  const { filled, leftOut, notUsed } = rules;
  return {
    ...(filled.length === 0 ? {} : { filledByRules: [...filled] }),
    ...(leftOut.length === 0 ? {} : { leftOutOfRules: [...leftOut] }),
    ...(notUsed === null ? {} : { rulesNotUsed: notUsed }),
  };
}
