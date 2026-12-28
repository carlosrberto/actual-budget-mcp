// Sets, changes or clears the category of one transaction.

import { isRecord, isTextOrNull, MALFORMED } from "../plain-data.js";
import type { CategoryChange, Written } from "../types.js";
import { checkCategoryChange } from "../write-rules.js";
import type { ChangeKind } from "./kind.js";
import { existing } from "./stored.js";
import { idsOf } from "./touched.js";

export const setCategory: ChangeKind<CategoryChange, Written> = {
  parse(value) {
    if (!isRecord(value)) return MALFORMED;
    const { transactionId, from, to } = value;
    return typeof transactionId === "string" &&
      isTextOrNull(from) &&
      isTextOrNull(to)
      ? { transactionId, from, to }
      : MALFORMED;
  },

  idsAsked: (asked) => [asked.transactionId],

  touched: (written) =>
    written.changed ? { ids: idsOf(written, false) } : null,

  async make(asked, copy) {
    const stored = existing(await copy.transaction(asked.transactionId));
    const { transaction } = stored;
    // Already so: a repeat, whatever it says it replaces.
    if (!transaction.isSplit && transaction.categoryId === asked.to) {
      return { transaction, changed: false };
    }
    checkCategoryChange(stored, asked, await copy.budget());
    return copy.change(transaction.id, (write) =>
      write.update({ id: transaction.id, category: asked.to }),
    );
  },
};
