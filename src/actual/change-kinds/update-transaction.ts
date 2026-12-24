// Changes the account, day, amount, payee or notes of one transaction.

import { checkUpdate, pending } from "../edit-rules.js";
import { isRecord, isTextOrNull, MALFORMED } from "../plain-data.js";
import type {
  TransactionFields,
  TransactionUpdate,
  Updated,
} from "../types.js";
import type { ChangeKind } from "./kind.js";
import { existing, namedWithState, payeeOf } from "./stored.js";
import { beforeOf, idsOf, makesPayee } from "./touched.js";

function fieldsOf(value: unknown): TransactionFields | typeof MALFORMED {
  if (!isRecord(value)) return MALFORMED;
  const { accountId, date, amount, notes } = value;
  const payee = value.payee === undefined ? undefined : payeeOf(value.payee);
  if (
    !(accountId === undefined || typeof accountId === "string") ||
    !(date === undefined || typeof date === "string") ||
    !(amount === undefined || typeof amount === "number") ||
    !(notes === undefined || isTextOrNull(notes)) ||
    payee === MALFORMED
  ) {
    return MALFORMED;
  }
  return {
    ...(accountId === undefined ? {} : { accountId }),
    ...(date === undefined ? {} : { date }),
    ...(amount === undefined ? {} : { amount }),
    ...(payee === undefined ? {} : { payee }),
    ...(notes === undefined ? {} : { notes }),
  };
}

export const updateTransaction: ChangeKind<TransactionUpdate, Updated> = {
  parse(value) {
    const named = namedWithState(value);
    if (named === MALFORMED || !isRecord(value)) return MALFORMED;
    const to = fieldsOf(value.to);
    return to === MALFORMED ? MALFORMED : { ...named, to };
  },

  idsAsked: (asked) => [asked.transactionId],

  touched: (written, asked) =>
    written.changed
      ? {
          // One of that name already there was no change, and made none.
          ids: idsOf(
            written,
            makesPayee(asked.to.payee) &&
              written.previous.payeeId !== written.transaction.payeeId,
          ),
          before: beforeOf(written.previous, written.transaction),
        }
      : null,

  async make(asked, copy) {
    const stored = existing(await copy.transaction(asked.transactionId));
    const previous = stored.transaction;
    const to = pending(previous, asked.to, await copy.payees());
    // Already so: a repeat, whatever it says the transaction is.
    if (Object.keys(to).length === 0) {
      return { transaction: previous, changed: false, previous };
    }
    checkUpdate(stored, { ...asked, to }, await copy.budget());
    const { accountId, payee, ...fields } = to;
    const written = await copy.change(previous.id, async (write) =>
      write.update({
        id: previous.id,
        ...fields,
        ...(accountId === undefined ? {} : { account: accountId }),
        ...(payee === undefined ? {} : { payee: await write.payeeIdOf(payee) }),
      }),
    );
    return { ...written, previous };
  },
};
