// What adding, changing and deleting a rule must be, as plain checks over the
// rules there are (decision 0052). They run in the worker, on the copy the
// change is made in.
//
// Read in Actual 26.12.0 (loot-core's src/server/rules/ and
// src/server/transactions/transaction-rules.ts, in @actual-app/api's
// dist/index.js):
// - `rule-add` and `rule-update` check that each value is of the right kind,
//   and not that what an id names is there, nor whether another rule is the
//   same;
// - a rule with no condition never runs (`evalConditions`);
// - a text that a transaction doesn't have is read as "" (`Condition.eval`), so
//   `is ""` fits all that have none, and `isNot ""` those that have some;
// - two rules with the same conditions run in the order of their ids, which
//   are random, and one with a list before one with a value (`rankRules`); the
//   last one to set a field wins;
// - `rule-delete` refuses a schedule's, answering false; `rule-update` doesn't;
// - a payee that stands for an account makes a transaction half a transfer.
//
// A refusal never has a name or a rule's text: they are the budget's.

import { ActualError } from "./errors.js";
import {
  hasParts,
  hasValueOfItsKind,
  isById,
  nearlySameWhen,
  type StoredPart,
  sameActions,
  sameWhen,
  storedCondition,
} from "./rule-terms.js";
import type { KnownRule } from "./rules.js";
import type {
  Rule,
  RuleAction,
  RuleCondition,
  RuleParts,
  RuleRemoval,
  RuleUpdate,
} from "./types.js";
import {
  accountOf,
  type BudgetParts,
  checkCategoryExists,
  checkNotes,
  invalid,
  MAX_CENTS,
  notFound,
} from "./write-rules.js";

const MAX_CONDITIONS = 20;
const MAX_ACTIONS = 10;
/** The most values of one condition. */
const MAX_VALUES = 50;
const MAX_TEXT = 500;

const NOTHING = "Nothing was changed.";

function checkId(
  field: "payee" | "account" | "category",
  id: string,
  budget: BudgetParts,
): void {
  if (field === "account") accountOf(id, budget);
  else if (field === "category") checkCategoryExists(id, budget);
  else if (!budget.payees.some((payee) => payee.id === id)) {
    throw notFound("No payee has that id.");
  }
}

function checkCondition(condition: RuleCondition, budget: BudgetParts): void {
  const { field, op, value, direction } = condition;
  if (!hasValueOfItsKind(condition)) {
    throw invalid(`A condition on ${field} can't have that \`op\` or value.`);
  }
  const values = Array.isArray(value) ? value : [value];
  if (values.length === 0 || values.length > MAX_VALUES) {
    throw invalid(`A condition's list must have 1 to ${MAX_VALUES} values.`);
  }
  for (const item of values) {
    if (item === null) continue;
    if (typeof item === "number") {
      if (Math.abs(item) > MAX_CENTS)
        throw invalid("That amount is too large.");
      if (direction !== null && item < 0) {
        throw invalid("With a direction, an amount has no sign.");
      }
    } else if (isById(field)) {
      checkId(field, item, budget);
    } else if (item.length > MAX_TEXT) {
      throw invalid(`A condition's text can have ${MAX_TEXT} characters.`);
    } else if (item === "" && op === "is") {
      throw invalid(
        "An empty text fits every transaction that has none, as those typed in by hand: say which text.",
      );
    } else if (item === "" && op !== "isNot") {
      throw invalid(`\`${op}\` needs some text.`);
    }
  }
}

function checkAction({ does, value }: RuleAction, budget: BudgetParts): void {
  if (does === "set-category") {
    checkCategoryExists(value, budget);
  } else if (does === "set-payee") {
    checkId("payee", value, budget);
    const payee = budget.payees.find(({ id }) => id === value);
    if (payee?.transferAccountId !== null) {
      throw invalid(
        "A rule can't set a payee that stands for an account: it would make half a transfer.",
      );
    }
  } else {
    if (value === "") throw invalid("Say which text goes in the notes.");
    checkNotes(value);
  }
}

/** Throws unless the parts given can be written; one left out isn't looked at. */
function checkParts(
  { conditions, actions }: Partial<RuleParts>,
  budget: BudgetParts,
): void {
  if (conditions !== undefined) {
    if (conditions.length === 0 || conditions.length > MAX_CONDITIONS) {
      throw invalid(`A rule must have 1 to ${MAX_CONDITIONS} conditions.`);
    }
    for (const condition of conditions) checkCondition(condition, budget);
  }
  if (actions === undefined) return;
  if (actions.length === 0 || actions.length > MAX_ACTIONS) {
    throw invalid(`A rule must have 1 to ${MAX_ACTIONS} actions.`);
  }
  const set = setIn(actions);
  if (new Set(set).size < set.length) {
    throw invalid("A rule sets each field once.");
  }
  for (const action of actions) checkAction(action, budget);
}

/** What these actions replace, which the last rule to run decides. */
const setIn = (actions: readonly RuleAction[]) =>
  actions.map(({ does }) => does).filter((does) => does.startsWith("set-"));

const isSame = (one: RuleParts, other: RuleParts) =>
  sameWhen(one, other) && sameActions(one.actions, other.actions);

/** The rules that can be changed, but for one. */
const othersThan = (rules: readonly Rule[], id: string | null) =>
  rules.flatMap((rule) =>
    rule.id !== id && rule.readOnly === null && rule.parts !== null
      ? [{ id: rule.id, parts: rule.parts }]
      : [],
  );

/** Throws if another rule, on the same transactions, sets the same thing. */
function checkAgrees(
  parts: RuleParts,
  others: readonly { parts: RuleParts }[],
) {
  const set = setIn(parts.actions);
  const clash = others.some(
    (other) =>
      nearlySameWhen(other.parts, parts) &&
      setIn(other.parts.actions).some((does) => set.includes(does)),
  );
  if (clash) {
    throw invalid(
      `Another rule has the same conditions and sets the same thing. Only the last of the two would count, and nobody chooses which: change that one instead. list_rules has it. ${NOTHING}`,
    );
  }
}

/** Null to add it, or the id of the rule that is the very same. */
export function checkNewRule(
  asked: RuleParts,
  rules: readonly Rule[],
  budget: BudgetParts,
): string | null {
  const others = othersThan(rules, null);
  const same = others.find(({ parts }) => isSame(parts, asked));
  if (same !== undefined) return same.id;
  checkParts(asked, budget);
  checkAgrees(asked, others);
  return null;
}

function ruleOf(rules: readonly Rule[], id: string): Rule {
  const rule = rules.find((item) => item.id === id);
  if (rule === undefined) throw notFound("No rule has that id.");
  return rule;
}

const SCHEDULE_S = `That rule is a schedule's. update_schedule changes what the schedule says; anything else, and deleting it, is done in Actual. ${NOTHING}`;

function checkCurrent(rule: Rule, current: string): void {
  if (rule.text === current) return;
  throw new ActualError("changed-since", {
    reason:
      "The rule doesn't say what `current` does. Look at it again with list_rules, and ask the person.",
  });
}

/** Throws unless the rule can be changed so; false when it is so already. */
export function checkRuleUpdate(
  { ruleId, current, to }: RuleUpdate,
  rules: readonly Rule[],
  budget: BudgetParts,
): boolean {
  const rule = ruleOf(rules, ruleId);
  if (rule.readOnly === "schedule") throw invalid(SCHEDULE_S);
  if (rule.parts === null) {
    throw invalid(
      `That rule has something that can't be written from here, and would lose it: the person changes it in Actual. ${NOTHING}`,
    );
  }
  const { stage, conditionsOp, conditions, actions } = to;
  if (
    [stage, conditionsOp, conditions, actions].every((it) => it === undefined)
  ) {
    throw invalid("Say what to change.");
  }
  const { parts } = rule;
  if (hasParts(parts, to)) return false;
  checkCurrent(rule, current);
  checkParts(to, budget);
  const others = othersThan(rules, ruleId);
  const left: RuleParts = {
    stage: stage ?? parts.stage,
    conditionsOp: conditionsOp ?? parts.conditionsOp,
    conditions: conditions ?? parts.conditions,
    actions: actions ?? parts.actions,
  };
  if (others.some((other) => isSame(other.parts, left))) {
    throw invalid(
      `Another rule says exactly that already: delete this one instead. ${NOTHING}`,
    );
  }
  checkAgrees(left, others);
  return true;
}

const STAGES: readonly RuleParts["stage"][] = ["pre", "default", "post"];

/** The payees that a condition on these asks for, by id. */
const payeesAsked = (conditions: readonly StoredPart[]) =>
  conditions
    .filter(
      ({ field, op }) => field === "payee" && (op === "is" || op === "oneOf"),
    )
    .flatMap(({ value }) => value);

/**
 * The rules for a payee that this one replaces by another: run after it, they
 * see the new one, and no more act. A schedule's is among them, and then a
 * payment isn't linked to it. One of an earlier stage has run by then; of the
 * same one, it may be either.
 */
export function rulesMissing(
  { id, parts }: Rule,
  known: readonly KnownRule[],
): readonly Rule[] {
  const set = parts?.actions.find(({ does }) => does === "set-payee")?.value;
  if (parts === null || set === undefined) return [];
  const replaced = payeesAsked(parts.conditions.map(storedCondition)).filter(
    (payee) => payee !== set,
  );
  return known
    .filter(
      ({ rule, stored }) =>
        rule.id !== id &&
        STAGES.indexOf((stored.stage as "pre" | "post") ?? "default") >=
          STAGES.indexOf(parts.stage) &&
        payeesAsked(stored.conditions).some((payee) =>
          replaced.includes(payee),
        ),
    )
    .map(({ rule }) => rule);
}

/** The rule, once it is known that it can be deleted. */
export function checkRuleRemoval(
  { ruleId, current }: RuleRemoval,
  rules: readonly Rule[],
): Rule {
  const rule = ruleOf(rules, ruleId);
  if (rule.readOnly === "schedule") throw invalid(SCHEDULE_S);
  checkCurrent(rule, current);
  return rule;
}
