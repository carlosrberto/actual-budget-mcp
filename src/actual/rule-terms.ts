// What a rule says, from what Actual stores of it, and back. Plain functions
// over plain data, without Actual's library.
//
// Read in Actual 26.12.0 (loot-core's src/server/rules/condition.ts, action.ts
// and rule.ts, and src/shared/rules.ts, in @actual-app/api's dist/index.js; the
// app's rule editor is desktop-client's RuleEditor.tsx):
// - an amount is integer cents, compared with its sign; with the option
//   `inflow` or `outflow` only money in, or out, matches, and is compared
//   without it. Between two is `{ num1, num2 }`;
// - text is compared in lower case, and is stored as it was typed;
// - a condition on a payee, an account or a category has its id, or null for
//   none. Those that look for text in it (`contains`, `matches`) look in the id;
// - of a transaction with none, `isNot` holds for any id, and `notOneOf` never;
// - an action has options when it is a template, a formula or a part of a
//   split; the app gives `splitIndex: 0` to the others, which is no split
//   (`execActions`).
//
// A rule with anything that isn't said here is never written again: what it
// has would be lost.

import { isRecord } from "./plain-data.js";
import type {
  RuleAction,
  RuleCondition,
  RuleDoes,
  RuleField,
  RuleOp,
  RuleParts,
} from "./types.js";

/** A condition or an action as Actual gives it, and takes it. */
export interface StoredPart {
  readonly op: string;
  readonly field?: string | null;
  readonly value?: unknown;
  readonly options?: Readonly<Record<string, unknown>> | null;
}

/** A rule as Actual gives it. */
export interface StoredRule {
  readonly id: string;
  /** `pre`, `post`, or null for neither. */
  readonly stage: string | null;
  readonly conditionsOp: string;
  readonly conditions: readonly StoredPart[];
  readonly actions: readonly StoredPart[];
}

const FIELDS: Readonly<Record<RuleField, string>> = {
  payee: "payee",
  importedPayee: "imported_payee",
  account: "account",
  category: "category",
  notes: "notes",
  amount: "amount",
};

const OPS: Readonly<Record<RuleOp, string>> = {
  is: "is",
  isNot: "isNot",
  oneOf: "oneOf",
  notOneOf: "notOneOf",
  contains: "contains",
  doesNotContain: "doesNotContain",
  isApprox: "isapprox",
  isBetween: "isbetween",
  gt: "gt",
  gte: "gte",
  lt: "lt",
  lte: "lte",
};

const ACTIONS: Readonly<
  Record<RuleDoes, { readonly op: string; readonly field?: string }>
> = {
  "set-category": { op: "set", field: "category" },
  "set-payee": { op: "set", field: "payee" },
  "set-notes": { op: "set", field: "notes" },
  "prepend-notes": { op: "prepend-notes" },
  "append-notes": { op: "append-notes" },
};

const BY_ID: readonly RuleOp[] = ["is", "isNot", "oneOf", "notOneOf"];
const BY_TEXT: readonly RuleOp[] = [
  "is",
  "isNot",
  "contains",
  "doesNotContain",
];

/** What each field can be compared by, as Actual has it (`FIELD_INFO`). */
export const OPS_OF: Readonly<Record<RuleField, readonly RuleOp[]>> = {
  payee: BY_ID,
  account: BY_ID,
  category: BY_ID,
  importedPayee: [...BY_TEXT, "oneOf", "notOneOf"],
  notes: BY_TEXT,
  amount: ["is", "isApprox", "isBetween", "gt", "gte", "lt", "lte"],
};

/** Whether the field holds the id of something of the budget. */
export const isById = (
  field: RuleField,
): field is "payee" | "account" | "category" =>
  field === "payee" || field === "account" || field === "category";

export const isRuleField = (value: unknown): value is RuleField =>
  typeof value === "string" && Object.hasOwn(FIELDS, value);

export const isRuleOp = (value: unknown): value is RuleOp =>
  typeof value === "string" && Object.hasOwn(OPS, value);

export const isRuleDoes = (value: unknown): value is RuleDoes =>
  typeof value === "string" && Object.hasOwn(ACTIONS, value);

/** Whether a rule has that id as the value of a condition or of an action. */
export const ruleHasId = (
  {
    conditions,
    actions,
  }: { conditions: readonly unknown[]; actions: readonly unknown[] },
  id: string,
): boolean =>
  [...conditions, ...actions].some(
    (part) =>
      isRecord(part) &&
      (Array.isArray(part.value) ? part.value.includes(id) : part.value === id),
  );

const isText = (value: unknown): value is string => typeof value === "string";
const isCents = (value: unknown): value is number =>
  Number.isSafeInteger(value);

/** Whether the value is of the kind that the field and the operation take. */
export function hasValueOfItsKind({
  field,
  op,
  value,
  direction,
}: RuleCondition): boolean {
  if (!OPS_OF[field].includes(op)) return false;
  if (field === "amount") {
    return op === "isBetween"
      ? Array.isArray(value) && value.length === 2 && value.every(isCents)
      : isCents(value);
  }
  if (direction !== null) return false;
  if (op === "oneOf" || op === "notOneOf") {
    return Array.isArray(value) && value.every(isText);
  }
  // A transaction is always in an account.
  if (value === null) return field === "payee" || field === "category";
  return isText(value);
}

const keyOf = <K extends string>(
  names: Readonly<Record<K, string>>,
  stored: unknown,
): K | null =>
  (Object.keys(names) as K[]).find((key) => names[key] === stored) ?? null;

/** The direction its options say; undefined for any other option. */
function directionFrom(
  options: StoredPart["options"],
): RuleCondition["direction"] | undefined {
  const set = Object.entries(options ?? {}).filter(([, value]) => value);
  if (set.length === 0) return null;
  const [[name, value] = [], another] = set;
  if (another !== undefined || value !== true) return undefined;
  if (name === "inflow") return "in";
  return name === "outflow" ? "out" : undefined;
}

/** Null for a condition that can't be said here. */
export function conditionFrom(stored: StoredPart): RuleCondition | null {
  const field = keyOf(FIELDS, stored.field);
  const op = keyOf(OPS, stored.op);
  const direction = directionFrom(stored.options);
  if (field === null || op === null || direction === undefined) return null;
  const { value } = stored;
  const between =
    op === "isBetween" && isRecord(value) ? [value.num1, value.num2] : value;
  const condition = { field, op, value: between, direction } as RuleCondition;
  return hasValueOfItsKind(condition) ? condition : null;
}

/** Null for an action that can't be said here. */
export function actionFrom(stored: StoredPart): RuleAction | null {
  const { op, field, value, options } = stored;
  const does = (Object.keys(ACTIONS) as RuleDoes[]).find(
    (key) =>
      ACTIONS[key].op === op &&
      // Actual gives the field of those that add to the notes too.
      (op !== "set" || ACTIONS[key].field === field),
  );
  const plain = Object.values(options ?? {}).every((option) => !option);
  return does !== undefined && plain && isText(value) ? { does, value } : null;
}

/** What a stored rule says; null when it says more than can be said here. */
export function partsFrom({
  stage,
  conditionsOp,
  conditions,
  actions,
}: StoredRule): RuleParts | null {
  const said = conditions.map(conditionFrom);
  const done = actions.map(actionFrom);
  if (
    (stage !== null && stage !== "pre" && stage !== "post") ||
    (conditionsOp !== "and" && conditionsOp !== "or") ||
    said.includes(null) ||
    done.includes(null)
  ) {
    return null;
  }
  return {
    stage: stage ?? "default",
    conditionsOp,
    conditions: said.filter((item) => item !== null),
    actions: done.filter((item) => item !== null),
  };
}

export function storedCondition({
  field,
  op,
  value,
  direction,
}: RuleCondition): StoredPart {
  return {
    field: FIELDS[field],
    op: OPS[op],
    value:
      op === "isBetween" && Array.isArray(value)
        ? { num1: value[0], num2: value[1] }
        : value,
    ...(direction === null
      ? {}
      : { options: direction === "in" ? { inflow: true } : { outflow: true } }),
  };
}

export const storedAction = ({ does, value }: RuleAction): StoredPart => ({
  ...ACTIONS[does],
  value,
});

/** The stored rule with these parts replaced, and the others as they were. */
export function storedWith(
  rule: Omit<StoredRule, "id">,
  { stage, conditionsOp, conditions, actions }: Partial<RuleParts>,
): Omit<StoredRule, "id"> {
  return {
    stage:
      stage === undefined ? rule.stage : stage === "default" ? null : stage,
    conditionsOp: conditionsOp ?? rule.conditionsOp,
    conditions: conditions?.map(storedCondition) ?? rule.conditions,
    actions: actions?.map(storedAction) ?? rule.actions,
  };
}

export const storedFromParts = (parts: RuleParts): Omit<StoredRule, "id"> =>
  storedWith(
    { stage: null, conditionsOp: "and", conditions: [], actions: [] },
    parts,
  );

/** The id of the schedule whose rule it is; null when it is no schedule's. */
export function scheduleIdOf({ actions }: StoredRule): string | null {
  const link = actions.find(({ op }) => op === "link-schedule");
  return link === undefined ? null : String(link.value);
}

/** Smaller first: two amounts are the same either way, as Actual sorts them. */
const inOrder = (one: string | number, other: string | number) =>
  typeof one === "number" && typeof other === "number"
    ? one - other
    : String(one) < String(other)
      ? -1
      : 1;

/** Conditions as text to compare: they, and a list, are the same in any order. */
function keyOfAll(
  conditions: readonly RuleCondition[],
  read: (condition: RuleCondition) => RuleCondition,
): string {
  const keys = conditions.map(read).map(({ field, op, value, direction }) => {
    const said =
      typeof value === "object" && value !== null
        ? [...value].sort(inOrder)
        : value;
    return JSON.stringify([field, op, said, direction]);
  });
  return [...new Set(keys)].sort().join("\n");
}

const asWritten = (condition: RuleCondition) => condition;

/** Text in lower case, and each of a list once, as Actual compares them. */
function asCompared(condition: RuleCondition): RuleCondition {
  const { field, op, value } = condition;
  const item = <T extends string | number>(one: T) =>
    typeof one === "number" || isById(field) ? one : one.toLowerCase();
  if (value === null) return condition;
  if (typeof value !== "object") return { ...condition, value: item(value) };
  // Between two equal amounts there are still two.
  if (op === "isBetween") return condition;
  return { ...condition, value: [...new Set(value.map(item))] };
}

/** The operation that one value alone takes, for a list of one. */
const OF_ONE: Partial<Readonly<Record<RuleOp, RuleOp>>> = {
  oneOf: "is",
  notOneOf: "isNot",
};

function listOfOneAs(
  condition: RuleCondition,
  ops: Partial<Readonly<Record<RuleOp, RuleOp>>>,
): RuleCondition {
  const compared = asCompared(condition);
  const { op, value } = compared;
  const alone = ops[op];
  if (alone === undefined || !Array.isArray(value)) return compared;
  const [only, another] = value;
  return only === undefined || another !== undefined
    ? compared
    : { ...compared, op: alone, value: only };
}

/**
 * A list of one, as the value alone. Not `notOneOf` on a payee or a category:
 * with none, `isNot` holds and it doesn't.
 */
const asMeant = (condition: RuleCondition) =>
  listOfOneAs(
    condition,
    condition.field === "payee" || condition.field === "category"
      ? { oneOf: "is" }
      : OF_ONE,
  );

/** The same, that difference left out. */
const asMeantNearly = (condition: RuleCondition) =>
  listOfOneAs(condition, OF_ONE);

/** Whether both do the same, in the same order: text is added in that order. */
export const sameActions = (
  one: readonly RuleAction[],
  other: readonly RuleAction[],
): boolean =>
  one.length === other.length &&
  one.every(
    ({ does, value }, place) =>
      other[place]?.does === does && other[place].value === value,
  );

/** Whether a rule has these parts, as they are written. */
export const hasParts = (parts: RuleParts, to: Partial<RuleParts>): boolean =>
  (to.stage ?? parts.stage) === parts.stage &&
  (to.conditionsOp ?? parts.conditionsOp) === parts.conditionsOp &&
  (to.conditions === undefined ||
    keyOfAll(to.conditions, asWritten) ===
      keyOfAll(parts.conditions, asWritten)) &&
  (to.actions === undefined || sameActions(to.actions, parts.actions));

function sameWhenRead(
  one: RuleParts,
  other: RuleParts,
  read: (condition: RuleCondition) => RuleCondition,
): boolean {
  const keyOf = ({ conditions }: RuleParts) => keyOfAll(conditions, read);
  return (
    one.stage === other.stage &&
    keyOf(one) === keyOf(other) &&
    // Of one condition, all and any are the same.
    (one.conditionsOp === other.conditionsOp || one.conditions.length === 1)
  );
}

/**
 * Whether both act at the same stage on the same transactions, by conditions
 * that say the same: upper and lower case, and a list of one or its value.
 */
export const sameWhen = (one: RuleParts, other: RuleParts): boolean =>
  sameWhenRead(one, other, asMeant);

/**
 * The same, for telling whether two rules get in each other's way: also when
 * they differ only on transactions with no payee, or no category.
 */
export const nearlySameWhen = (one: RuleParts, other: RuleParts): boolean =>
  sameWhenRead(one, other, asMeantNearly);
