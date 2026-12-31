// Deletes a rule that is no schedule's (decision 0052).

import { ActualError } from "../errors.js";
import { isRecord, MALFORMED } from "../plain-data.js";
import { checkRuleRemoval } from "../rule-checks.js";
import type { RuleRemoval, RuleRemoved } from "../types.js";
import type { ChangeKind } from "./kind.js";
import { rulesOf } from "./rule-args.js";

export const deleteRule: ChangeKind<RuleRemoval, RuleRemoved> = {
  parse(value) {
    if (!isRecord(value)) return MALFORMED;
    const { ruleId, current } = value;
    return typeof ruleId === "string" && typeof current === "string"
      ? { ruleId, current }
      : MALFORMED;
  },

  idsAsked: ({ ruleId }) => [ruleId],

  touched: ({ changed }, { ruleId }) => (changed ? { ids: [ruleId] } : null),

  async make(asked, copy) {
    const { ruleId } = asked;
    const rules = rulesOf(await copy.rules());
    const isThere = rules.some(({ id }) => id === ruleId);
    if (!isThere && (await copy.ruleWasDeleted(ruleId))) {
      return { changed: false, rule: null };
    }
    const rule = checkRuleRemoval(asked, rules);
    await copy.commit((write) => write.deleteRule(ruleId));
    return copy.readBack(async () => {
      if (!(await copy.ruleWasDeleted(ruleId))) {
        throw new ActualError("write-unconfirmed");
      }
      return { changed: true, rule };
    });
  },
};
