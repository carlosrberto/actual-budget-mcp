// What a new transaction takes from the person's rules: a category or
// notes it was asked without, and nothing else (decision 0037). Takes one
// transaction and what the rules made of it, and gives back the
// transaction to add and what to say of the rules. Plain functions over
// plain data, without Actual's library.
//
// Read in @actual-app/api 26.12.0 (loot-core, in dist/index.js):
// - a rule can set the category, payee, notes, cleared state, account, date
//   and amount (RuleEditor.tsx), divide the row (`subtransactions`,
//   `execSplitActions`) or delete it (`tombstone`, `Action.exec`);
// - a payee that stands for an account makes it half a transfer;
// - Actual's app, too, fills only what is empty of one being typed in
//   (desktop-client's transactions/table/utils.ts,
//   `shouldApplyRuleChange`).

import { ActualError } from "./errors.js";
import type { NewRow } from "./new-rows.js";
import type {
  FilledField,
  NewTransaction,
  RuledField,
  RulesNotUsed,
  RulesReport,
  Transaction,
} from "./types.js";
import { type BudgetParts, checkCategory, checkNotes } from "./write-rules.js";

/** A row as the rules left it: any field, of any type. */
export type RuledRow = Readonly<Record<string, unknown>>;

/** What came of running the rules over a row, or why none was run to its end. */
export type RuleOutcome =
  | { readonly ruled: RuledRow }
  | { readonly notRun: "may-make-payee" | "failed" };

export interface Filling {
  /** The transaction as asked, with what the rules filled in. */
  readonly transaction: NewTransaction;
  readonly report: RulesReport;
}

const FIELDS: readonly RuledField[] = [
  "account",
  "date",
  "amount",
  "payee",
  "category",
  "notes",
  "cleared",
];

/** The transaction with that field filled in, as `asked` names it. */
const FILL: Readonly<
  Record<FilledField, (asked: NewTransaction, value: string) => NewTransaction>
> = {
  category: (asked, categoryId) => ({ ...asked, categoryId }),
  notes: (asked, notes) => ({ ...asked, notes }),
};

const isFillable = (field: RuledField): field is FilledField => field in FILL;

/** What a row has in a field; none is null, however it is written. */
function fieldOf(row: NewRow | RuledRow, field: RuledField): unknown {
  const value = (row as RuledRow)[field] ?? null;
  return value === "" ? null : value;
}

/** Why nothing may be taken from the rules: they made something else of it. */
function whyNotUsed(
  ruled: RuledRow,
  { payees }: BudgetParts,
): RulesNotUsed | null {
  if (ruled.tombstone) return "delete";
  if (ruled.subtransactions !== undefined) return "split";
  const payee = payees.find(({ id }) => id === ruled.payee);
  return (payee?.transferAccountId ?? null) === null ? null : "transfer";
}

/** Whether the budget can hold it with what was filled in. */
function canHold(filled: NewTransaction, budget: BudgetParts): boolean {
  try {
    checkCategory(filled, budget);
    checkNotes(filled.notes);
    return true;
  } catch (thrown) {
    if (thrown instanceof ActualError) return false;
    throw thrown;
  }
}

/** `row` is the one the rules were run over, for `asked`. */
export function fillFromRules(
  asked: NewTransaction,
  row: NewRow,
  outcome: RuleOutcome,
  budget: BudgetParts,
): Filling {
  const notUsed =
    "notRun" in outcome ? outcome.notRun : whyNotUsed(outcome.ruled, budget);
  if ("notRun" in outcome || notUsed !== null) {
    return {
      transaction: asked,
      report: { filled: [], leftOut: [], notUsed },
    };
  }
  let transaction = asked;
  const filled: FilledField[] = [];
  const leftOut: RuledField[] = [];
  for (const field of FIELDS) {
    const wanted = fieldOf(outcome.ruled, field);
    const given = fieldOf(row, field);
    if (wanted === given) continue;
    if (given === null && typeof wanted === "string" && isFillable(field)) {
      const candidate = FILL[field](transaction, wanted);
      if (canHold(candidate, budget)) {
        transaction = candidate;
        filled.push(field);
        continue;
      }
    }
    leftOut.push(field);
  }
  return { transaction, report: { filled, leftOut, notUsed } };
}

/**
 * What a repeat says of the rules, which are run again as they are by now:
 * filled is only what is stored with the value they give, as anyone may have
 * changed the rules, or the transaction, since.
 */
export function reportOfRepeat(
  { transaction, report }: Filling,
  stored: Transaction,
): RulesReport {
  const asFilled: Readonly<Record<FilledField, boolean>> = {
    category: stored.categoryId === transaction.categoryId,
    notes: stored.notes === transaction.notes,
  };
  return { ...report, filled: report.filled.filter((it) => asFilled[it]) };
}
