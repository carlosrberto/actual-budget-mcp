// Adds a rule (decision 0052). It has no name, and Actual gives it an id of its
// own, so a repeat finds it by its being exactly the same.

import { ActualError } from "../errors.js";
import { MALFORMED } from "../plain-data.js";
import { checkNewRule, rulesMissing } from "../rule-checks.js";
import { sameActions, sameWhen, storedFromParts } from "../rule-terms.js";
import type { RuleCreated, RuleParts } from "../types.js";
import type { ChangeKind } from "./kind.js";
import { knownRule, rulePartsFrom, rulesOf } from "./rule-args.js";

export const createRule: ChangeKind<RuleParts, RuleCreated> = {
  parse(value) {
    const parts = rulePartsFrom(value);
    if (parts === MALFORMED) return MALFORMED;
    const { stage, conditionsOp, conditions, actions } = parts;
    return stage && conditionsOp && conditions && actions
      ? { stage, conditionsOp, conditions, actions }
      : MALFORMED;
  },

  // It has no id until Actual makes it.
  idsAsked: () => [],

  touched: ({ changed, rule }) => (changed ? { ids: [rule.id] } : null),

  async make(asked, copy) {
    const before = await copy.rules();
    const doneId = checkNewRule(asked, rulesOf(before), await copy.budget());
    if (doneId !== null) {
      const { rule } = knownRule(before, doneId);
      return { changed: false, rule, mayStop: rulesMissing(rule, before) };
    }
    let id = "";
    await copy.commit(async (write) => {
      id = await write.createRule(storedFromParts(asked));
    });
    return copy.readBack(async () => {
      const now = await copy.rules();
      const { rule } = knownRule(now, id);
      if (
        rule.parts === null ||
        !sameWhen(rule.parts, asked) ||
        !sameActions(rule.parts.actions, asked.actions)
      ) {
        throw new ActualError("write-unconfirmed");
      }
      return { changed: true, rule, mayStop: rulesMissing(rule, now) };
    });
  },
};
