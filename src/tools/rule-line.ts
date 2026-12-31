// What the tools of rules share: how a call says a rule's conditions and
// actions, and how an answer shows a rule (decision 0052).

import * as z from "zod";
import type {
  Account,
  BudgetFormat,
  CategoryGroup,
  Payee,
  Rule,
  RuleAction,
  RuleCondition,
  RuleParts,
} from "../actual/index.js";
import { hasValueOfItsKind, OPS_OF } from "../actual/rule-terms.js";
import { categoriesOf } from "./category-place.js";
import { exactAmount, signedCents, signedInput } from "./money.js";
import { type Named, pick } from "./named.js";
import { ToolFailure } from "./types.js";

const FIELDS = [
  "payee",
  "importedPayee",
  "account",
  "category",
  "notes",
  "amount",
] as const;

const OPS = [
  "is",
  "isNot",
  "oneOf",
  "notOneOf",
  "contains",
  "doesNotContain",
  "isApprox",
  "isBetween",
  "gt",
  "gte",
  "lt",
  "lte",
] as const;

const DOES = [
  "set-category",
  "set-payee",
  "set-notes",
  "prepend-notes",
  "append-notes",
] as const;

const conditionSchema = z.strictObject({
  field: z
    .enum(FIELDS)
    .describe("`importedPayee` is the text that the bank gave for the payee."),
  op: z
    .enum(OPS)
    .describe(
      "`payee`, `account` and `category` take is, isNot, oneOf and notOneOf; `importedPayee` those, contains and doesNotContain; `notes` is, isNot, contains and doesNotContain; `amount` is, isApprox (within 7.5%), isBetween, gt, gte, lt and lte.",
    ),
  value: z
    .union([z.string(), z.array(z.string()), z.null()])
    .describe(
      'A payee, an account or a category by id or exact name, null for a transaction with no payee or category; text, where upper or lower case is the same, and empty only for isNot, which then fits any text; or an amount in the budget\'s currency, as text, not in cents: "12.50". A list for oneOf and notOneOf, and two amounts for isBetween.',
    ),
  direction: z
    .enum(["in", "out"])
    .optional()
    .describe(
      'For an amount: only money received (`in`) or spent (`out`), its amount without a sign. Left out, the amount has one: "-12.50" is money spent.',
    ),
});

const actionSchema = z.strictObject({
  does: z
    .enum(DOES)
    .describe(
      "What it does to the transaction; prepend-notes and append-notes add to its notes, with no space of their own.",
    ),
  value: z
    .string()
    .describe("The category or the payee, by id or exact name, or the text."),
});

const stageSchema = z.enum(["pre", "default", "post"]);
const joinSchema = z.enum(["and", "or"]);

export const stageInput = stageSchema.describe(
  "When it runs: before the other rules (`pre`), among them, or after (`post`). A later rule sees what an earlier one set, and wins over it.",
);

export const conditionsOpInput = joinSchema.describe(
  "Whether all the conditions must hold (`and`), or any (`or`).",
);

export const conditionsInput = z
  .array(conditionSchema)
  .min(1)
  .max(20)
  .describe("Which transactions it acts on.");

export const actionsInput = z
  .array(actionSchema)
  .min(1)
  .max(10)
  .describe("What it does, in order. A payee it sets is one there is.");

/** The rule a call is about: it has no name. */
export const ruleInput = z
  .string()
  .min(1)
  .describe("The rule's id, from list_rules: a rule has no name.");

export const currentRuleInput = z
  .string()
  .min(1)
  .describe(
    "The rule's `text`, exactly as list_rules gives it now. If the rule says anything else by now, nothing is changed.",
  );

/** What the names in a call may be of. */
export interface RuleBudget {
  readonly accounts: readonly Account[];
  readonly groups: readonly CategoryGroup[];
  readonly payees: readonly Payee[];
  readonly format: BudgetFormat;
}

/** What of an open budget its rules may name. */
export async function readRuleBudget(open: {
  accounts(): Promise<readonly Account[]>;
  categoryGroups(): Promise<readonly CategoryGroup[]>;
  payees(): Promise<readonly Payee[]>;
  format(): Promise<BudgetFormat>;
}): Promise<RuleBudget> {
  return {
    accounts: await open.accounts(),
    groups: await open.categoryGroups(),
    payees: await open.payees(),
    format: await open.format(),
  };
}

const AMOUNT = signedInput("");

function centsOf(value: string, format: BudgetFormat): number {
  if (!AMOUNT.safeParse(value).success) {
    throw new ToolFailure(
      "invalid-request",
      'Write an amount as digits, with a point before any decimals: "12.50".',
    );
  }
  return signedCents(value, format);
}

function idIn(
  kind: "payee" | "account" | "category",
  wanted: string,
  { accounts, groups, payees }: RuleBudget,
): string {
  const items: Readonly<Record<typeof kind, readonly Named[]>> = {
    payee: payees,
    account: accounts,
    category: categoriesOf(groups),
  };
  return pick(items[kind], wanted, kind).id;
}

/**
 * Conditions as the budget has them; the adapter checks what each can be. An
 * amount that `present`, the rule's own, have is taken as it is: a rule made in
 * Actual can have decimals that the currency hasn't, and is given back whole.
 */
export function conditionsOf(
  asked: z.output<typeof conditionsInput>,
  budget: RuleBudget,
  present: readonly RuleCondition[] = [],
): readonly RuleCondition[] {
  const amounts = new Map(
    present
      .flatMap(({ value }) => value)
      .filter((value) => typeof value === "number")
      .map((cents) => [exactAmount(cents), cents]),
  );
  return asked.map(({ field, op, value, direction }) => {
    const one = (item: string) => {
      if (field === "amount") {
        return amounts.get(item) ?? centsOf(item, budget.format);
      }
      return field === "notes" || field === "importedPayee"
        ? item
        : idIn(field, item, budget);
    };
    const isList = op === "oneOf" || op === "notOneOf" || op === "isBetween";
    if (Array.isArray(value) !== isList) {
      throw new ToolFailure(
        "invalid-request",
        `\`${op}\` takes ${isList ? "a list" : "one value, not a list"}.`,
      );
    }
    if (op === "isBetween" && value?.length !== 2) {
      throw new ToolFailure(
        "invalid-request",
        "`isBetween` takes two amounts.",
      );
    }
    const condition: RuleCondition = {
      field,
      op,
      value:
        value === null
          ? null
          : typeof value === "string"
            ? one(value)
            : value.map(one),
      direction: direction ?? null,
    };
    // The adapter takes none that can't be: it wouldn't be a rule at all.
    if (!hasValueOfItsKind(condition)) {
      throw new ToolFailure(
        "invalid-request",
        `A condition on ${field} takes ${OPS_OF[field].join(", ")}; \`direction\` is for an amount alone, and null for a payee or a category.`,
      );
    }
    return condition;
  });
}

export const actionsOf = (
  asked: z.output<typeof actionsInput>,
  budget: RuleBudget,
): readonly RuleAction[] =>
  asked.map(({ does, value }) => {
    if (does === "set-category") {
      return { does, value: idIn("category", value, budget) };
    }
    return {
      does,
      value: does === "set-payee" ? idIn("payee", value, budget) : value,
    };
  });

export const ruleSchema = z.strictObject({
  id: z.string(),
  text: z
    .string()
    .describe(
      "All that it says, in one line: show this to the person. A long text or list is cut, and ends in a mark of the whole.",
    ),
  stage: stageSchema.nullable(),
  conditionsOp: joinSchema.nullable(),
  conditions: z
    .array(conditionSchema)
    .nullable()
    .describe(
      "As create_rule and update_rule take them, with ids. Null, as `actions` and the two before are, for one that is read-only here.",
    ),
  actions: z.array(actionSchema).nullable(),
  readOnly: z
    .enum(["schedule", "unsupported"])
    .nullable()
    .describe(
      "Why update_rule refuses it: it is a schedule's, which isn't deleted here either; or it says something that only Actual can write, such as a split, a formula or a regular expression.",
    ),
  schedule: z
    .strictObject({ id: z.string(), name: z.string().nullable() })
    .nullable()
    .describe("The schedule whose rule it is."),
  names: z
    .array(
      z.strictObject({
        id: z.string(),
        kind: z.enum(["payee", "account", "category", "category group"]),
        name: z
          .string()
          .nullable()
          .describe("Null when the budget has it no more."),
      }),
    )
    .describe("What each id in it is."),
});

/** Rules an answer points at, by the line that says each. */
export const ruleLinesSchema = z.array(
  z.strictObject({
    id: z.string(),
    text: z.string(),
    schedule: z.string().nullable().describe("The schedule whose rule it is."),
  }),
);

/** What a rule that replaces a payee may stop. */
export const mayStopSchema = ruleLinesSchema.describe(
  "Only when the rule replaces a payee: the other rules for that payee, which may no more act on its new transactions, as they see the new one. If it is a schedule's, its payments may no more be linked to it, and one that posts by itself adds them twice. Tell the person.",
);

export const describeRuleLines = (
  rules: readonly Rule[],
): z.input<typeof ruleLinesSchema> =>
  rules.map(({ id, text, schedule }) => ({
    id,
    text,
    schedule: schedule === null ? null : (schedule.name ?? schedule.id),
  }));

function describeCondition({
  field,
  op,
  value,
  direction,
}: RuleCondition): z.input<typeof conditionSchema> {
  const one = (item: string | number) =>
    typeof item === "number" ? exactAmount(item) : item;
  return {
    field,
    op,
    value:
      value === null
        ? null
        : typeof value === "object"
          ? value.map(one)
          : one(value),
    ...(direction === null ? {} : { direction }),
  };
}

export function describeRule({
  id,
  text,
  parts,
  readOnly,
  schedule,
  named,
}: Rule): z.input<typeof ruleSchema> {
  const shown: RuleParts | null = readOnly === null ? parts : null;
  return {
    id,
    text,
    stage: shown?.stage ?? null,
    conditionsOp: shown?.conditionsOp ?? null,
    conditions: shown?.conditions.map(describeCondition) ?? null,
    actions: shown?.actions.map((action) => ({ ...action })) ?? null,
    readOnly,
    schedule: schedule === null ? null : { ...schedule },
    names: named.map(({ id: itsId, kind, name }) => ({
      id: itsId,
      kind,
      name,
    })),
  };
}
