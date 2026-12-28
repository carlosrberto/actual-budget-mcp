// What setting and moving budgeted amounts share: saving them, and making
// sure that they are what the budget has afterwards.

import { haveAmounts } from "../budget-rules.js";
import { ActualError } from "../errors.js";
import type { Budgeted, BudgetedAmount, BudgetMonth } from "../types.js";
import type { ChangeCopy, ChangeWriter } from "./kind.js";

/** Nothing was sent: the month is as the call wants it. */
export const asItWas = (month: BudgetMonth): Budgeted => ({
  changed: false,
  before: month,
  now: month,
});

/**
 * Makes the change, and reads the month again. The sync that sends it also
 * brings what others changed, and Actual keeps the latest write of each
 * amount: one made in the app in the same second could win on one side of a
 * move alone. So unless each category has its amount, it isn't confirmed.
 */
export async function saveAmounts(
  copy: ChangeCopy,
  before: BudgetMonth,
  amounts: readonly BudgetedAmount[],
  make: (write: ChangeWriter) => Promise<void>,
): Promise<Budgeted> {
  await copy.commit(make);
  return copy.readBack(async () => {
    const now = await copy.budgetMonth(before.month);
    if (!haveAmounts(now, amounts)) throw new ActualError("write-unconfirmed");
    return { changed: true, before, now };
  });
}
