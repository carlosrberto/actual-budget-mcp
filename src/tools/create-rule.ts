// create_rule: adds a rule (decision 0052). It has no request key: a rule is
// known by what it says, by which the adapter finds it again
// (src/actual/rule-checks.ts).

import * as z from "zod";
import { defineChange, ON_YES } from "./define-change.js";
import {
  actionsInput,
  actionsOf,
  conditionsInput,
  conditionsOf,
  conditionsOpInput,
  describeRule,
  describeRuleLines,
  mayStopSchema,
  readRuleBudget,
  ruleSchema,
  stageInput,
} from "./rule-line.js";

const input = z.strictObject({
  conditions: conditionsInput,
  conditionsOp: conditionsOpInput.default("and"),
  actions: actionsInput,
  stage: stageInput.default("default"),
});

const output = z.strictObject({
  created: z
    .boolean()
    .describe(
      "False when a rule says the same already, as after an earlier, equal call: nothing was added, and `rule` is that one.",
    ),
  rule: ruleSchema,
  mayStop: mayStopSchema,
});

export const createRule = defineChange({
  name: "create_rule",
  title: "Create a rule",
  description: `Adds a rule, which Actual runs on each new transaction, imported or typed in: if it is what \`conditions\` say, \`actions\` set its category, its payee or its notes. It changes none of the transactions there are. ${ON_YES} First look for one with list_rules: another with the same conditions that sets the same thing is refused, as no one could tell which would win: change that one with update_rule. For what a bank writes, use \`importedPayee\` with contains.`,
  input,
  output,
  destructive: false,
  idempotent: true,
  repeat: { by: "own-name", names: ["conditions", "actions"] },
  run: ({ conditions, conditionsOp, actions, stage }, { budget }) =>
    budget.edit(async (open) => {
      const has = await readRuleBudget(open);
      const { changed, rule, mayStop } = await open.createRule({
        stage,
        conditionsOp,
        conditions: conditionsOf(conditions, has),
        actions: actionsOf(actions, has),
      });
      return {
        created: changed,
        rule: describeRule(rule),
        mayStop: describeRuleLines(mayStop),
      };
    }),
});
