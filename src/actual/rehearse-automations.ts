// What applying the automations of several categories would leave them with:
// Actual applies them in this copy of the budget, which is never sent, and
// the amounts are read from it (decision 0046).
//
// Read in @actual-app/api 26.12.0 (loot-core's src/server/budget/
// goal-template.ts and template-notes.ts, in dist/index.js):
//
// - `budget/apply-multiple-templates` (`applyMultipleCategoryTemplates`)
//   works the categories out together, as the app does: by priority, sharing
//   what there is to budget, counting what they have budgeted now as money
//   to share again. So applying twice leaves the same. A category alone
//   (`dryRunCategoryTemplate`) knows none of that.
// - It first runs `storeNoteTemplates()` for the whole budget, which writes
//   what it reads in the notes of categories nobody named. That is why it is
//   only ever run in a copy that is thrown away: what is saved afterwards is
//   the named categories' amounts alone, in another copy (set-budgeted.ts).
// - It answers a message, not what it set: `templates-applied`,
//   `templates-up-to-date`, or `template-errors`, with nothing set.
// - Given no category it applies every one of the budget.
//
// The copy can't be sent: it has no session once it is open, and local.ts
// refuses whatever is asked of it after this.

import { checkApplying } from "./automation-rules.js";
import { readAutomationsOf } from "./automations.js";
import { readBudgetMonth } from "./budget-months.js";
import { categoryIn } from "./budget-rules.js";
import { ActualError } from "./errors.js";
import { isRecord } from "./plain-data.js";
import { type Library, read } from "./query.js";
import type { AutomationsApplying, AutomationsRehearsed } from "./types.js";

const APPLIED = ["templates-applied", "templates-up-to-date"];

export async function rehearseAutomations(
  library: Library,
  { month, categoryIds }: AutomationsApplying,
): Promise<AutomationsRehearsed> {
  const before = await readBudgetMonth(month);
  const found = await readAutomationsOf(library, month, categoryIds);
  const projected = checkApplying(categoryIds, found);
  const answer: unknown = await read(() =>
    library.send("budget/apply-multiple-templates", {
      month,
      categoryIds: [...categoryIds],
    }),
  );
  if (!isRecord(answer) || !APPLIED.includes(String(answer.message))) {
    throw new ActualError("actual-error", {
      reason: "Actual didn't apply the automations. Nothing was changed.",
    });
  }
  const after = await readBudgetMonth(month);
  return {
    before,
    categories: categoryIds.map((categoryId, index) => {
      const amount = categoryIn(after, categoryId)?.budgeted;
      if (amount === null || amount === undefined) {
        throw new ActualError("actual-error");
      }
      return { categoryId, amount, projected: projected[index] ?? 0 };
    }),
  };
}
