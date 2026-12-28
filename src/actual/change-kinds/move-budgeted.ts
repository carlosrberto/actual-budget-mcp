// Moves part of what is budgeted for one category to another in one month,
// with the line that Actual adds to the month's notes: both sides and the
// line, or nothing (decision 0038).

import {
  amountsMoved,
  checkMove,
  MAX_BUDGETED_REASON,
} from "../budget-rules.js";
import { isRecord, MALFORMED } from "../plain-data.js";
import type { Budgeted, BudgetedMove } from "../types.js";
import { asItWas, saveAmounts } from "./budgeted.js";
import type { ChangeKind } from "./kind.js";

export const moveBudgeted: ChangeKind<BudgetedMove, Budgeted> = {
  parse(value) {
    if (!isRecord(value)) return MALFORMED;
    const { month, fromId, toId, amount, fromBudgeted, toBudgeted } = value;
    return typeof month === "string" &&
      typeof fromId === "string" &&
      typeof toId === "string" &&
      typeof amount === "number" &&
      typeof fromBudgeted === "number" &&
      typeof toBudgeted === "number"
      ? { month, fromId, toId, amount, fromBudgeted, toBudgeted }
      : MALFORMED;
  },

  maxReason: MAX_BUDGETED_REASON,

  idsAsked: ({ fromId, toId }) => [fromId, toId],
  touched: ({ changed }, { fromId, toId }) =>
    changed ? { ids: [fromId, toId] } : null,

  async make(move, copy) {
    const before = await copy.budgetMonth(move.month);
    const format = await copy.format();
    if (checkMove(move, before, format) === "done") return asItWas(before);
    return saveAmounts(copy, before, amountsMoved(move), (write) =>
      write.moveBudgeted(move, format.currency.code),
    );
  },
};
