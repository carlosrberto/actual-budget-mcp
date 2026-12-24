// The adapter's interface for a change: types.ts's reads, and the changes
// there are (change-kinds/). Types only.

import type { BudgetChanges } from "./change-kinds/index.js";
import type { BudgetReader, BudgetSource } from "./types.js";

/** An open budget that takes one change, then only reads. */
export interface BudgetEditor extends BudgetReader, BudgetChanges {}

/** A budget source that can also open the budget for a change. */
export interface EditableSource extends BudgetSource {
  /** As `open`; refused (`writes-off`) unless this person's writes are on. */
  openToEdit(): Promise<BudgetEditor>;
}
