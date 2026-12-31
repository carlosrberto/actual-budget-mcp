// Replaces parts of a rule, each whole, and leaves the others as they are
// (decision 0052).

import { ActualError } from "../errors.js";
import { isRecord, MALFORMED } from "../plain-data.js";
import { checkRuleUpdate, rulesMissing } from "../rule-checks.js";
import { hasParts, storedWith } from "../rule-terms.js";
import type { RuleUpdate, RuleUpdated } from "../types.js";
import type { ChangeKind } from "./kind.js";
import { knownRule, rulePartsFrom, rulesOf } from "./rule-args.js";

export const updateRule: ChangeKind<RuleUpdate, RuleUpdated> = {
  parse(value) {
    if (!isRecord(value)) return MALFORMED;
    const { ruleId, current } = value;
    const to = rulePartsFrom(value.to);
    return typeof ruleId === "string" &&
      typeof current === "string" &&
      to !== MALFORMED
      ? { ruleId, current, to }
      : MALFORMED;
  },

  idsAsked: ({ ruleId }) => [ruleId],

  touched: ({ changed, rule }) => (changed ? { ids: [rule.id] } : null),

  async make(asked, copy) {
    const { ruleId, to } = asked;
    const before = await copy.rules();
    const changes = checkRuleUpdate(
      asked,
      rulesOf(before),
      await copy.budget(),
    );
    const { rule: previous, stored } = knownRule(before, ruleId);
    if (!changes) {
      const mayStop = rulesMissing(previous, before);
      return { changed: false, previous, rule: previous, mayStop };
    }
    await copy.commit((write) =>
      write.updateRule({ id: ruleId, ...storedWith(stored, to) }),
    );
    return copy.readBack(async () => {
      const now = await copy.rules();
      const { rule } = knownRule(now, ruleId);
      if (rule.parts === null || !hasParts(rule.parts, to))
        throw new ActualError("write-unconfirmed");
      const mayStop = rulesMissing(rule, now);
      return { changed: true, previous, rule, mayStop };
    });
  },
};
