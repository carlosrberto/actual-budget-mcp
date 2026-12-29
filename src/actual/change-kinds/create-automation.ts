// Adds an automation to a category, after those it has, which stay exactly as
// they are stored (decision 0046).

import { checkAddition, newStored } from "../automation-rules.js";
import { MALFORMED } from "../plain-data.js";
import type { AutomationsChanged, NewAutomation } from "../types.js";
import { categoryNowFrom, proposedFrom } from "./automation-args.js";
import { alreadySo, listToChange, saveList } from "./automations.js";
import type { ChangeKind } from "./kind.js";

export const createAutomation: ChangeKind<NewAutomation, AutomationsChanged> = {
  parse(value) {
    const category = categoryNowFrom(value);
    const proposed = proposedFrom(value);
    return category === MALFORMED || proposed === MALFORMED
      ? MALFORMED
      : { ...category, ...proposed };
  },

  idsAsked: ({ categoryId }) => [categoryId],

  touched: ({ changed }, { categoryId }) =>
    changed ? { ids: [categoryId] } : null,

  async make(asked, copy) {
    const { terms, current } = asked;
    const { type } = await copy.budgetMonth(asked.month);
    const { category, list } = await listToChange(copy, asked.categoryId);
    const schedule =
      terms.kind === "cover-schedule"
        ? await copy.schedule(terms.scheduleId)
        : null;
    const added = newStored(terms, list, {
      income: category?.income === true,
      tracking: type === "tracking",
      schedule: schedule?.schedule ?? null,
      today: copy.today(),
    });
    const next = checkAddition(list, current, added);
    return next === "done"
      ? alreadySo(copy, asked)
      : saveList(copy, asked, next);
  },
};
