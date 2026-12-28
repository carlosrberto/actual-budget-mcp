// Sets what is budgeted for several categories in one month: all of them, or
// none (decision 0038).

import {
  categoryIn,
  checkAmounts,
  MAX_BUDGETED_REASON,
} from "../budget-rules.js";
import { isRecord, MALFORMED } from "../plain-data.js";
import type { Budgeted, BudgetedChange } from "../types.js";
import { asItWas, saveAmounts } from "./budgeted.js";
import type { ChangeKind } from "./kind.js";

type Asked = BudgetedChange["categories"][number];

function amountOf(value: unknown): Asked | typeof MALFORMED {
  if (!isRecord(value)) return MALFORMED;
  const { categoryId, current, amount } = value;
  return typeof categoryId === "string" &&
    typeof current === "number" &&
    typeof amount === "number"
    ? { categoryId, current, amount }
    : MALFORMED;
}

export const setBudgeted: ChangeKind<BudgetedChange, Budgeted> = {
  parse(value) {
    if (!isRecord(value) || !Array.isArray(value.categories)) return MALFORMED;
    const { month } = value;
    const categories: Asked[] = [];
    for (const item of value.categories) {
      const asked = amountOf(item);
      if (asked === MALFORMED) return MALFORMED;
      categories.push(asked);
    }
    return typeof month === "string" ? { month, categories } : MALFORMED;
  },

  maxReason: MAX_BUDGETED_REASON,

  idsAsked: ({ categories }) => categories.map(({ categoryId }) => categoryId),

  touched({ changed, before }, { categories }) {
    if (!changed) return null;
    const written = categories.filter(
      ({ categoryId, amount }) =>
        categoryIn(before, categoryId)?.budgeted !== amount,
    );
    return { ids: written.map(({ categoryId }) => categoryId) };
  },

  async make(asked, copy) {
    const before = await copy.budgetMonth(asked.month);
    const amounts = checkAmounts(asked, before, await copy.format());
    if (amounts.length === 0) return asItWas(before);
    // Those that had theirs already are looked at again too: the answer says
    // that every category has the amount asked for.
    return saveAmounts(copy, before, asked.categories, (write) =>
      write.setBudgeted(asked.month, amounts),
    );
  },
};
