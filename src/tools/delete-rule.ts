// delete_rule: deletes a rule that is no schedule's (decision 0052).

import * as z from "zod";
import { defineChange, ON_YES } from "./define-change.js";
import {
  currentRuleInput,
  describeRule,
  ruleInput,
  ruleSchema,
} from "./rule-line.js";

const input = z.strictObject({ rule: ruleInput, current: currentRuleInput });

const output = z.strictObject({
  deleted: z
    .boolean()
    .describe("False when it had been deleted already, and nothing was done."),
  rule: ruleSchema
    .nullable()
    .describe(
      "The one deleted; null when it was already. With its parts, create_rule makes an equal one; one that is `unsupported` is made again only in Actual.",
    ),
});

export const deleteRule = defineChange({
  name: "delete_rule",
  title: "Delete a rule",
  description: `Deletes a rule: new transactions aren't filled in by it any more, and those there are stay as they are. ${ON_YES} A schedule's rule is refused: it goes with its schedule, in Actual. If the person learns categories in Actual, categorizing the same payee again there may make a rule like it.`,
  input,
  output,
  destructive: true,
  idempotent: true,
  repeat: { by: "expected-state", states: ["current"] },
  run: ({ rule: ruleId, current }, { budget }) =>
    budget.edit(async (open) => {
      const { changed, rule } = await open.deleteRule({ ruleId, current });
      return {
        deleted: changed,
        rule: rule === null ? null : describeRule(rule),
      };
    }),
});
