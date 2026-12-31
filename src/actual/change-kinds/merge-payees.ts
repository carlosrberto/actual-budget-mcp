// Merges payees into one, which takes what they have (decision 0053).

import { ActualError } from "../errors.js";
import {
  checkMerge,
  newlyDisagreeing,
  transactionsOf,
} from "../merge-rules.js";
import { isRecord, MALFORMED } from "../plain-data.js";
import { ruleHasId } from "../rule-terms.js";
import type { PayeeMerge, PayeesMerged, PayeeUse } from "../types.js";
import type { ChangeCopy, ChangeKind } from "./kind.js";

/**
 * Throws, before anything is sent, unless the one kept has it all. Actual
 * leaves some payees out in silence, and what it leaves could change.
 */
async function checkMoved(
  copy: ChangeCopy,
  { keepId, mergeIds }: PayeeMerge,
  expected: number,
): Promise<void> {
  const there = new Set((await copy.payees()).map(({ id }) => id));
  const [kept] = await copy.payeeUse([keepId]);
  if (
    !there.has(keepId) ||
    mergeIds.some((id) => there.has(id)) ||
    kept?.transactions !== expected
  ) {
    throw new ActualError("actual-error", {
      reason: "Actual didn't merge them as it should, so nothing was sent.",
    });
  }
}

export const mergePayees: ChangeKind<PayeeMerge, PayeesMerged> = {
  parse(value) {
    if (!isRecord(value)) return MALFORMED;
    const { keepId, mergeIds, transactionCount } = value;
    return typeof keepId === "string" &&
      Array.isArray(mergeIds) &&
      mergeIds.every((id) => typeof id === "string") &&
      typeof transactionCount === "number"
      ? { keepId, mergeIds, transactionCount }
      : MALFORMED;
  },

  idsAsked: ({ keepId, mergeIds }) => [keepId, ...mergeIds],

  touched: ({ changed }, asked) =>
    changed ? { ids: mergePayees.idsAsked(asked) } : null,

  async make(asked, copy) {
    const { keepId, mergeIds } = asked;
    const [kept, ...merged] = (await copy.payeeUse([
      keepId,
      ...mergeIds,
    ])) as readonly [PayeeUse, ...PayeeUse[]];
    const payees = await copy.payees();
    const deleted = await copy.deletedPayees(
      mergeIds.filter((id) => !payees.some((payee) => payee.id === id)),
    );
    if (!checkMerge(asked, payees, deleted, { kept, merged })) {
      return {
        changed: false,
        kept,
        merged: [],
        rules: 0,
        schedules: 0,
        disagreeing: [],
      };
    }
    const before = await copy.rules();
    const naming = before.filter(({ stored }) =>
      mergeIds.some((id) => ruleHasId(stored, id)),
    );
    const schedules = naming.filter(({ rule }) => rule.schedule !== null);
    await copy.commit(async (write) => {
      await write.mergePayees(keepId, mergeIds);
      const all = transactionsOf([kept, ...merged]);
      await checkMoved(copy, asked, all);
    });
    return copy.readBack(async () => {
      const there = new Set((await copy.payees()).map(({ id }) => id));
      if (!there.has(keepId) || mergeIds.some((id) => there.has(id))) {
        throw new ActualError("write-unconfirmed");
      }
      const [now] = await copy.payeeUse([keepId]);
      return {
        changed: true,
        kept: now ?? kept,
        merged,
        rules: naming.length - schedules.length,
        schedules: schedules.length,
        disagreeing: newlyDisagreeing(before, await copy.rules()),
      };
    });
  },
};
