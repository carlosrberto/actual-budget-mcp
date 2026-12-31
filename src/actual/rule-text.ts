// A rule in one line, for a person to read and for a call to say which rule it
// saw. So two rules that aren't the same never have the same line: a name that
// several have goes with its id, and what is cut ends in a mark of the whole.
// Plain functions over plain data, without Actual's library.

import { createHash } from "node:crypto";
import { formatAmount } from "./format.js";
import {
  actionFrom,
  conditionFrom,
  isById,
  type StoredPart,
  type StoredRule,
} from "./rule-terms.js";
import type {
  BudgetFormat,
  RuleAction,
  RuleCondition,
  RuleNamed,
  RuleOp,
} from "./types.js";

/** What the ids in a rule may be of, and how the budget writes amounts. */
export interface RuleNames {
  readonly items: Readonly<
    Record<
      RuleNamed["kind"],
      readonly { readonly id: string; readonly name: string }[]
    >
  >;
  readonly format: BudgetFormat;
}

/** The longest text said whole, and the most items of a list. */
const MAX_TEXT = 200;
const MAX_ITEMS = 10;

const markOf = (whole: string) =>
  `#${createHash("sha256").update(whole).digest("hex").slice(0, 12)}`;

/** Text in quotes; cut, with a mark of the whole, when it is long. */
function quoted(text: string): string {
  return text.length <= MAX_TEXT
    ? JSON.stringify(text)
    : `${JSON.stringify(text.slice(0, MAX_TEXT))}… (${markOf(text)})`;
}

function listed(items: readonly string[]): string {
  const more = items.length - MAX_ITEMS;
  return more <= 0
    ? items.join(", ")
    : `${items.slice(0, MAX_ITEMS).join(", ")} and ${more} more (${markOf(JSON.stringify(items))})`;
}

function nameOf(kind: RuleNamed["kind"], id: string, names: RuleNames) {
  const items = names.items[kind];
  const found = items.find((item) => item.id === id);
  if (found === undefined) return `a deleted ${kind} (${quoted(id)})`;
  const shared = items.some(
    (item) => item.id !== id && item.name === found.name,
  );
  return shared ? `${quoted(found.name)} (${id})` : quoted(found.name);
}

/** As the app writes it, with the decimals it has even if the app hides them. */
function amountText(cents: number, { format }: RuleNames): string {
  return formatAmount(
    cents,
    cents % 100 === 0
      ? format
      : {
          ...format,
          hideFraction: false,
          currency: { ...format.currency, decimalPlaces: 2 },
        },
  );
}

/** With the sign it has: in a rule, money in is above 0 and money out below. */
const signedText = (cents: number, names: RuleNames) =>
  `${cents > 0 ? "+" : ""}${amountText(cents, names)}`;

/** The lowest and highest cents that fit, both included. */
function rangeOf(op: RuleOp, value: number | readonly number[]) {
  const [one = 0, two = one] = typeof value === "number" ? [value] : value;
  switch (op) {
    case "gt":
      return [one + 1, Number.POSITIVE_INFINITY] as const;
    case "gte":
      return [one, Number.POSITIVE_INFINITY] as const;
    case "lt":
      return [Number.NEGATIVE_INFINITY, one - 1] as const;
    case "lte":
      return [Number.NEGATIVE_INFINITY, one] as const;
    default:
      // About an amount is within a part of it, so it has the same sign.
      return [Math.min(one, two), Math.max(one, two)] as const;
  }
}

/**
 * Which way the money goes that a signed amount fits. "Less than +$50.00" is
 * also every payment, which its words alone don't say.
 */
function wayText(
  op: RuleOp,
  value: number | readonly number[],
  names: RuleNames,
): string {
  const [low, high] = rangeOf(op, value);
  if (low > 0) return "money in";
  if (high < 0) return "money out";
  if (low === 0 && high === 0) return "neither in nor out";
  if (low === 0) return "money in, or 0";
  if (high === 0) return "money out, or 0";
  const upTo = (money: string, end: number) => {
    if (!Number.isFinite(end)) return `any money ${money}`;
    // Of more or less than an amount, the amount itself isn't in it.
    const than = op === "gt" || op === "lt";
    const cents = Math.abs(end) + (than ? 1 : 0);
    return `money ${money} of ${than ? "less than" : "at most"} ${amountText(cents, names)}`;
  };
  return `${upTo("out", low)}, or ${upTo("in", high)}`;
}

const SAID: Readonly<Record<RuleOp, string>> = {
  is: "is",
  isNot: "is not",
  oneOf: "is one of",
  notOneOf: "is none of",
  contains: "contains",
  doesNotContain: "doesn't contain",
  isApprox: "is about",
  isBetween: "is between",
  gt: "is more than",
  gte: "is at least",
  lt: "is less than",
  lte: "is at most",
};

const AMOUNT = { in: "money in", out: "money out" } as const;

function conditionText(
  { field, op, value, direction }: RuleCondition,
  names: RuleNames,
): string {
  const one = (item: string | number) => {
    if (typeof item === "number") {
      return (direction === null ? signedText : amountText)(item, names);
    }
    return isById(field) ? nameOf(field, item, names) : quoted(item);
  };
  const what = field === "importedPayee" ? "imported payee" : field;
  const subject = direction === null ? what : AMOUNT[direction];
  const said =
    value === null
      ? "nothing"
      : typeof value !== "object"
        ? one(value)
        : op === "isBetween"
          ? value.map(one).join(" and ")
          : listed(value.map(one));
  const way =
    field === "amount" && direction === null
      ? ` (${wayText(op, value as number | readonly number[], names)})`
      : "";
  return `${subject} ${SAID[op]} ${said}${way}`;
}

function actionText({ does, value }: RuleAction, names: RuleNames): string {
  switch (does) {
    case "set-category":
      return `set the category to ${nameOf("category", value, names)}`;
    case "set-payee":
      return `set the payee to ${nameOf("payee", value, names)}`;
    case "set-notes":
      return `set the notes to ${quoted(value)}`;
    case "prepend-notes":
      return `add ${quoted(value)} before the notes`;
    case "append-notes":
      return `add ${quoted(value)} after the notes`;
  }
}

/** What each field that holds an id holds, those not written here included. */
const KINDS: Readonly<Record<string, RuleNamed["kind"]>> = {
  payee: "payee",
  account: "account",
  category: "category",
  category_group: "category group",
};

/** What looks for text in an id, so has none. */
const LOOKS_FOR_TEXT = ["contains", "doesNotContain", "matches"];

const kindOf = ({ field }: StoredPart) =>
  typeof field === "string" && Object.hasOwn(KINDS, field)
    ? KINDS[field]
    : undefined;

/** A condition or an action that isn't written here, as Actual has it. */
function otherText(part: StoredPart, names: RuleNames): string {
  const { op, field, value, options } = part;
  const kind = kindOf(part);
  const used = Object.entries(options ?? {}).filter(([, option]) => option);
  const byId = kind !== undefined && !LOOKS_FOR_TEXT.includes(op);
  return [
    ...(field ? [field] : []),
    op,
    ...(value === undefined || value === null
      ? []
      : [
          typeof value !== "string"
            ? cut(JSON.stringify(value))
            : byId
              ? nameOf(kind, value, names)
              : quoted(value),
        ]),
    ...(used.length === 0
      ? []
      : [`with ${cut(JSON.stringify(Object.fromEntries(used)))}`]),
  ].join(" ");
}

const cut = (json: string) =>
  json.length <= MAX_TEXT
    ? json
    : `${json.slice(0, MAX_TEXT)}… (${markOf(json)})`;

const WHEN: Readonly<Record<string, string>> = {
  pre: "Before other rules, if",
  post: "After other rules, if",
};

export function ruleText(rule: StoredRule, names: RuleNames): string {
  const conditions = rule.conditions.map((part) => {
    const condition = conditionFrom(part);
    return condition === null
      ? otherText(part, names)
      : conditionText(condition, names);
  });
  const actions = rule.actions.map((part) => {
    if (part.op === "link-schedule") {
      return `link it to the schedule ${quoted(String(part.value))}`;
    }
    if (part.op === "delete-transaction") return "delete the transaction";
    const action = actionFrom(part);
    return action === null ? otherText(part, names) : actionText(action, names);
  });
  const when = WHEN[rule.stage ?? ""] ?? "If";
  const joined = conditions.join(rule.conditionsOp === "or" ? " or " : " and ");
  return `${when} ${joined || "nothing, so never"}: ${actions.join("; ") || "do nothing"}.`;
}

/** Each thing of the budget that the rule has the id of, once. */
export function namedIn(
  { conditions, actions }: StoredRule,
  names: RuleNames,
): readonly RuleNamed[] {
  const found = new Map<string, RuleNamed>();
  for (const part of [...conditions, ...actions]) {
    const kind = kindOf(part);
    if (kind === undefined) continue;
    const ids = Array.isArray(part.value) ? part.value : [part.value];
    for (const id of ids) {
      if (typeof id !== "string" || id === "") continue;
      if (LOOKS_FOR_TEXT.includes(part.op)) continue;
      const item = names.items[kind].find((one) => one.id === id);
      found.set(`${kind} ${id}`, { kind, id, name: item?.name ?? null });
    }
  }
  return [...found.values()];
}
