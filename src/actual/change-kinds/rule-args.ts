// What the changes of a rule share: its parts as they came from another
// process, checked, and finding it again.

import { ActualError } from "../errors.js";
import { isRecord, MALFORMED } from "../plain-data.js";
import {
  hasValueOfItsKind,
  isRuleDoes,
  isRuleField,
  isRuleOp,
} from "../rule-terms.js";
import type { KnownRule } from "../rules.js";
import type { Rule, RuleAction, RuleCondition, RuleParts } from "../types.js";

const isStage = (value: unknown): value is RuleParts["stage"] =>
  value === "pre" || value === "default" || value === "post";

const isJoin = (value: unknown): value is RuleParts["conditionsOp"] =>
  value === "and" || value === "or";

function isCondition(value: unknown): value is RuleCondition {
  if (!isRecord(value)) return false;
  const { field, op, direction } = value;
  return (
    isRuleField(field) &&
    isRuleOp(op) &&
    (direction === null || direction === "in" || direction === "out") &&
    hasValueOfItsKind(value as unknown as RuleCondition)
  );
}

const isAction = (value: unknown): value is RuleAction =>
  isRecord(value) && isRuleDoes(value.does) && typeof value.value === "string";

/** The parts given; one left out isn't there. */
export function rulePartsFrom(
  value: unknown,
): Partial<RuleParts> | typeof MALFORMED {
  if (!isRecord(value)) return MALFORMED;
  const { stage, conditionsOp, conditions, actions } = value;
  if (
    !(stage === undefined || isStage(stage)) ||
    !(conditionsOp === undefined || isJoin(conditionsOp)) ||
    !(
      conditions === undefined ||
      (Array.isArray(conditions) && conditions.every(isCondition))
    ) ||
    !(
      actions === undefined ||
      (Array.isArray(actions) && actions.every(isAction))
    )
  ) {
    return MALFORMED;
  }
  return {
    ...(stage === undefined ? {} : { stage }),
    ...(conditionsOp === undefined ? {} : { conditionsOp }),
    ...(conditions === undefined ? {} : { conditions }),
    ...(actions === undefined ? {} : { actions }),
  };
}

export const rulesOf = (known: readonly KnownRule[]): readonly Rule[] =>
  known.map(({ rule }) => rule);

/** The rule with that id, which was just written or found. */
export function knownRule(known: readonly KnownRule[], id: string): KnownRule {
  const found = known.find(({ rule }) => rule.id === id);
  if (found === undefined) throw new ActualError("write-unconfirmed");
  return found;
}
