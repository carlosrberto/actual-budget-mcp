// What the changes of a transaction that is there share: finding it, and
// what the asker says it is.

import { ActualError } from "../errors.js";
import { isRecord, isTextOrNull, MALFORMED } from "../plain-data.js";
import type {
  NewTransaction,
  TransactionRemoval,
  TransactionState,
} from "../types.js";
import type { StoredRow } from "../write-rules.js";

export function existing(stored: StoredRow | null): StoredRow {
  if (stored !== null) return stored;
  throw new ActualError("not-found", {
    reason: "No transaction has that id.",
  });
}

export function payeeOf(
  value: unknown,
): NewTransaction["payee"] | typeof MALFORMED {
  if (value === null) return null;
  if (!isRecord(value)) return MALFORMED;
  if (typeof value.id === "string") return { id: value.id };
  if (typeof value.newName === "string") return { newName: value.newName };
  return MALFORMED;
}

function stateOf(value: unknown): TransactionState | typeof MALFORMED {
  if (!isRecord(value)) return MALFORMED;
  const { accountId, date, amount, payeeId, categoryId, notes } = value;
  return typeof accountId === "string" &&
    typeof date === "string" &&
    typeof amount === "number" &&
    isTextOrNull(payeeId) &&
    isTextOrNull(categoryId) &&
    isTextOrNull(notes)
    ? { accountId, date, amount, payeeId, categoryId, notes }
    : MALFORMED;
}

/** A transaction and what the asker says it is: all that a removal takes. */
export function namedWithState(
  value: unknown,
): TransactionRemoval | typeof MALFORMED {
  if (!isRecord(value)) return MALFORMED;
  const { transactionId } = value;
  const current = stateOf(value.current);
  return typeof transactionId === "string" && current !== MALFORMED
    ? { transactionId, current }
    : MALFORMED;
}
