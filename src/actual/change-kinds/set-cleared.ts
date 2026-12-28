// Marks transactions cleared, or uncleared: all of them, or none.

import {
  checkCleared,
  checkList,
  type FoundRow,
  MAX_CLEARED_REASON,
  rowsToMark,
} from "../cleared-rules.js";
import { isRecord, MALFORMED } from "../plain-data.js";
import type { ClearedChange, ClearedTarget, Written } from "../types.js";
import type { ChangeCopy, ChangeKind } from "./kind.js";
import { existing } from "./stored.js";

function targetOf(value: unknown): ClearedTarget | typeof MALFORMED {
  if (!isRecord(value)) return MALFORMED;
  const { transactionId, date, amount } = value;
  return typeof transactionId === "string" &&
    typeof date === "string" &&
    typeof amount === "number"
    ? { transactionId, date, amount }
    : MALFORMED;
}

async function find(id: string, copy: ChangeCopy): Promise<FoundRow> {
  const stored = await copy.transaction(id);
  if (stored === null) {
    return { gone: (await copy.wasDeleted(id)) ? "deleted" : "unknown" };
  }
  return {
    ...stored,
    parts: stored.transaction.isSplit ? await copy.parts(id) : [],
  };
}

/** One answer for each transaction, in the order they were asked. */
export const setCleared: ChangeKind<ClearedChange, readonly Written[]> = {
  parse(value) {
    if (!isRecord(value) || !Array.isArray(value.transactions)) {
      return MALFORMED;
    }
    const { cleared } = value;
    const transactions: ClearedTarget[] = [];
    for (const item of value.transactions) {
      const target = targetOf(item);
      if (target === MALFORMED) return MALFORMED;
      transactions.push(target);
    }
    return typeof cleared === "boolean" ? { transactions, cleared } : MALFORMED;
  },

  maxReason: MAX_CLEARED_REASON,

  idsAsked: (asked) =>
    asked.transactions.map(({ transactionId }) => transactionId),

  touched(written) {
    const changed = written.filter((item) => item.changed);
    return changed.length === 0
      ? null
      : { ids: changed.map(({ transaction }) => transaction.id) };
  },

  async make(asked, copy) {
    checkList(asked);
    const found: FoundRow[] = [];
    for (const { transactionId } of asked.transactions) {
      found.push(await find(transactionId, copy));
    }
    checkCleared(asked, found, await copy.budget());
    const { cleared } = asked;
    const marks = found.map((item) => rowsToMark(item, cleared));
    const rows = marks.flat().map((id) => ({ id, cleared }));
    // All so already: a repeat. Nothing is sent, so nothing is unconfirmed.
    if (rows.length === 0) {
      return found.flatMap((item) =>
        "gone" in item
          ? []
          : [{ transaction: item.transaction, changed: false }],
      );
    }
    await copy.commit((write) => write.update(...rows));
    // Any of them that can't be read back leaves the whole unconfirmed.
    return copy.readBack(async () => {
      const written: Written[] = [];
      for (const [index, { transactionId }] of asked.transactions.entries()) {
        const { transaction } = existing(await copy.transaction(transactionId));
        const changed = (marks[index]?.length ?? 0) > 0;
        written.push({ transaction, changed });
      }
      return written;
    });
  },
};
