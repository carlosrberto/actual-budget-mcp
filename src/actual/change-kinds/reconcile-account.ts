// Reconciles an account with its bank: locks what is cleared, and sets when
// it was last reconciled, both or neither (decision 0035).

import { isRecord, MALFORMED } from "../plain-data.js";
import {
  checkReconcile,
  MAX_RECONCILE_REASON,
  rowsToLock,
  standingOf,
} from "../reconcile-rules.js";
import type { ReconcileChange, Reconciled } from "../types.js";
import type { ChangeKind } from "./kind.js";

export const reconcileAccount: ChangeKind<ReconcileChange, Reconciled> = {
  parse(value) {
    if (!isRecord(value)) return MALFORMED;
    const { accountId, bankBalance, toLockCount } = value;
    return typeof accountId === "string" &&
      typeof bankBalance === "number" &&
      typeof toLockCount === "number"
      ? { accountId, bankBalance, toLockCount }
      : MALFORMED;
  },

  maxReason: MAX_RECONCILE_REASON,

  // The account alone: a first reconciling can lock years of transactions.
  idsAsked: ({ accountId }) => [accountId],
  touched: ({ changed }, { accountId }) =>
    changed ? { ids: [accountId] } : null,

  async make(asked, copy) {
    const { accountId, toLockCount } = asked;
    const rows = await copy.accountRows(accountId);
    const before = standingOf(rows);
    const { lastReconciled: previousLastReconciled } = before;
    const format = await copy.format();
    const next = checkReconcile(asked, rows, await copy.budget(), format);
    if (next === "done") {
      return {
        changed: false,
        lockedCount: 0,
        previousLastReconciled,
        now: before,
      };
    }
    const locks = rowsToLock(accountId, rows, await copy.splitParts(), format);
    await copy.commit((write) => write.reconcile(accountId, locks));
    return copy.readBack(async () => ({
      changed: true,
      lockedCount: toLockCount,
      previousLastReconciled,
      now: standingOf(await copy.accountRows(accountId)),
    }));
  },
};
