// Deletes one transaction.

import { checkRemoval } from "../edit-rules.js";
import { ActualError } from "../errors.js";
import type { Removed, TransactionRemoval } from "../types.js";
import type { ChangeKind } from "./kind.js";
import { existing, namedWithState } from "./stored.js";
import { beforeOf } from "./touched.js";

export const deleteTransaction: ChangeKind<TransactionRemoval, Removed> = {
  parse: namedWithState,

  idsAsked: (asked) => [asked.transactionId],

  touched: ({ previous }) =>
    previous === null
      ? null
      : { ids: [previous.id], before: beforeOf(previous) },

  async make(asked, copy) {
    const { transactionId: id } = asked;
    const there = await copy.transaction(id);
    // Deleted already: a repeat, or someone else did it.
    if (there === null && (await copy.wasDeleted(id))) {
      return { previous: null };
    }
    const stored = existing(there);
    checkRemoval(stored, asked, await copy.budget());
    await copy.commit((write) => write.remove(id));
    // Gone from the copy the server confirmed: only null says so.
    const left = await copy.transaction(id).catch(() => undefined);
    if (left !== null) throw new ActualError("write-unconfirmed");
    return { previous: stored.transaction };
  },
};
