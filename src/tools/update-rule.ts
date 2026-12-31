// update_rule: replaces parts of a rule (decision 0052). The call says what the
// rule says now, and the adapter refuses if it says something else by then
// (src/actual/rule-checks.ts).

import * as z from "zod";
import { defineChange, ON_YES } from "./define-change.js";
import {
  actionsInput,
  actionsOf,
  conditionsInput,
  conditionsOf,
  conditionsOpInput,
  currentRuleInput,
  describeRule,
  describeRuleLines,
  mayStopSchema,
  readRuleBudget,
  ruleInput,
  ruleSchema,
  stageInput,
} from "./rule-line.js";

const input = z.strictObject({
  rule: ruleInput,
  current: currentRuleInput,
  changes: z
    .strictObject({
      conditions: conditionsInput.optional(),
      conditionsOp: conditionsOpInput.optional(),
      actions: actionsInput.optional(),
      stage: stageInput.optional(),
    })
    .describe(
      "What to change, at least one; what is left out stays. `conditions` and `actions` replace the whole list: repeat those that stay, as list_rules gives them.",
    ),
});

const output = z.strictObject({
  changed: z
    .boolean()
    .describe(
      "False when the rule said it all already, and nothing was saved. If you made no such call before, compare its text with `current`: with another one, `rule` was the id of another rule, so tell the person.",
    ),
  previous: ruleSchema.describe("As it was: with it, it can be put back."),
  rule: ruleSchema.describe("As it is now."),
  mayStop: mayStopSchema,
});

export const updateRule = defineChange({
  name: "update_rule",
  title: "Update a rule",
  description: `Changes a rule: its conditions, its actions, how the conditions join, or when it runs. Everything else in it stays. It acts on new transactions from now on, and changes none of those there are. ${ON_YES} A rule that list_rules says is \`readOnly\` is refused: a schedule's is changed with update_schedule, and the others in Actual.`,
  input,
  output,
  destructive: true,
  idempotent: true,
  repeat: { by: "expected-state", states: ["current"] },
  run: ({ rule: ruleId, current, changes }, { budget }) =>
    budget.edit(async (open) => {
      const has = await readRuleBudget(open);
      const { conditions, conditionsOp, actions, stage } = changes;
      const present = (await open.rules()).find(({ id }) => id === ruleId);
      const { changed, previous, rule, mayStop } = await open.updateRule({
        ruleId,
        current,
        to: {
          ...(stage === undefined ? {} : { stage }),
          ...(conditionsOp === undefined ? {} : { conditionsOp }),
          ...(conditions === undefined
            ? {}
            : {
                conditions: conditionsOf(
                  conditions,
                  has,
                  present?.parts?.conditions,
                ),
              }),
          ...(actions === undefined
            ? {}
            : { actions: actionsOf(actions, has) }),
        },
      });
      return {
        changed,
        previous: describeRule(previous),
        rule: describeRule(rule),
        mayStop: describeRuleLines(mayStop),
      };
    }),
});
