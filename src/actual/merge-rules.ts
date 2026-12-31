// What merging payees must be, and which rules it leaves against each other, as
// plain functions (decision 0053). They run in the worker, on the copy the
// change is made in.
//
// Read in Actual 26.12.0 (`mergePayees`, loot-core's src/server/db/index.ts, in
// @actual-app/api's dist/index.js): it does nothing, and says nothing, if the
// payee to keep stands for an account, and leaves out in silence those to merge
// that do. An id of no payee makes it fail.
//
// A refusal never has a name: it is the budget's.

import { ActualError } from "./errors.js";
import { nearlySameWhen } from "./rule-terms.js";
import type { KnownRule } from "./rules.js";
import type {
  DeletedPayee,
  Payee,
  PayeeMerge,
  PayeeUse,
  Rule,
  RuleParts,
} from "./types.js";
import { invalid, notFound } from "./write-rules.js";

/** The most payees that one call merges. */
export const MAX_MERGED = 50;

const NOTHING = "Nothing was changed.";

const lookAgain = (reason: string) =>
  new ActualError("changed-since", {
    reason: `${reason} Look again with search_transactions and list_payees, and show it to the person. ${NOTHING}`,
  });

/** How many transactions these have, each part of a split counted. */
export const transactionsOf = (uses: readonly PayeeUse[]): number =>
  uses.reduce((sum, { transactions }) => sum + transactions, 0);

/**
 * Throws unless they can be merged. False when they are all gone already, as
 * after a first call: then the one kept has at least as many transactions as
 * the call says. Whether they were merged into it, Actual doesn't say.
 */
export function checkMerge(
  { keepId, mergeIds, transactionCount }: PayeeMerge,
  payees: readonly Payee[],
  deleted: readonly DeletedPayee[],
  use: { readonly kept: PayeeUse; readonly merged: readonly PayeeUse[] },
): boolean {
  if (
    mergeIds.length === 0 ||
    mergeIds.length > MAX_MERGED ||
    new Set(mergeIds).size < mergeIds.length
  ) {
    throw invalid(`Merge 1 to ${MAX_MERGED} payees, each said once.`);
  }
  if (mergeIds.includes(keepId)) {
    throw invalid("The payee to keep can't be one of those to merge.");
  }
  if (!Number.isSafeInteger(transactionCount) || transactionCount < 0) {
    throw invalid("The number of transactions must be 0 or more.");
  }
  const there = new Map(payees.map((payee) => [payee.id, payee]));
  const wasThere = new Set(deleted.map(({ id }) => id));
  if (
    !there.has(keepId) ||
    mergeIds.some((id) => !there.has(id) && !wasThere.has(id))
  ) {
    throw notFound("No payee has one of those ids.");
  }
  if (
    [keepId, ...mergeIds].some(
      (id) => (there.get(id)?.transferAccountId ?? null) !== null,
    )
  ) {
    throw invalid(
      `One of them stands for an account, for transfers: it can't be merged, nor take others. ${NOTHING}`,
    );
  }
  const gone = mergeIds.filter((id) => !there.has(id)).length;
  if (gone === mergeIds.length) {
    if (use.kept.transactions >= transactionCount) return false;
    throw lookAgain(
      `Those payees are gone, and the one to keep has ${use.kept.transactions} transactions, fewer than the call says would move: they weren't merged into it.`,
    );
  }
  if (gone > 0) {
    throw lookAgain(
      `Of the payees to merge, ${gone} ${gone === 1 ? "is" : "are"} gone already: leave out what list_payees doesn't have.`,
    );
  }
  const now = transactionsOf(use.merged);
  if (now !== transactionCount) {
    throw lookAgain(
      `Transactions that would move: ${now}, and the call says ${transactionCount}.`,
    );
  }
  return true;
}

/** Whether they set one thing to two values, on the same transactions. */
function disagree(one: RuleParts, other: RuleParts): boolean {
  return (
    nearlySameWhen(one, other) &&
    one.actions.some(
      ({ does, value }) =>
        does.startsWith("set-") &&
        other.actions.some((it) => it.does === does && it.value !== value),
    )
  );
}

/**
 * The rules that agreed before a merge and don't any more, as they are now:
 * those for two payees that became one. The last one that Actual runs wins, by
 * its own order (rule-checks.ts), which nobody chose.
 */
export function newlyDisagreeing(
  before: readonly KnownRule[],
  now: readonly KnownRule[],
): readonly Rule[] {
  const old = new Map(before.map(({ rule }) => [rule.id, rule.parts]));
  const against = (one: Rule, other: Rule) => {
    if (one.id === other.id || !one.parts || !other.parts) return false;
    if (!disagree(one.parts, other.parts)) return false;
    const [was, wasOther] = [old.get(one.id), old.get(other.id)];
    return !was || !wasOther || !disagree(was, wasOther);
  };
  const rules = now.map(({ rule }) => rule);
  return rules.filter((rule) => rules.some((other) => against(rule, other)));
}
