// Removes one of a category's automations. The others stay exactly as they
// are stored (decision 0046).

import { checkRemoval } from "../automation-rules.js";
import { automationFrom } from "../automation-terms.js";
import { isRecord, MALFORMED } from "../plain-data.js";
import type { AutomationRemoval, AutomationsChanged } from "../types.js";
import { categoryNowFrom } from "./automation-args.js";
import { alreadySo, listToChange, saveList } from "./automations.js";
import type { ChangeKind } from "./kind.js";

export const deleteAutomation: ChangeKind<
  AutomationRemoval,
  AutomationsChanged
> = {
  parse(value) {
    const category = categoryNowFrom(value);
    return isRecord(value) &&
      typeof value.automationId === "string" &&
      category !== MALFORMED
      ? { ...category, automationId: value.automationId }
      : MALFORMED;
  },

  idsAsked: ({ categoryId }) => [categoryId],

  touched: ({ changed }, { categoryId }) =>
    changed ? { ids: [categoryId] } : null,

  async make(asked, copy) {
    await copy.budgetMonth(asked.month);
    const { list } = await listToChange(copy, asked.categoryId);
    const place = checkRemoval(list, asked.current, asked.automationId);
    if (place === "done") return alreadySo(copy, asked);
    const removed = list[place];
    const saved = await saveList(copy, asked, list.toSpliced(place, 1));
    return {
      ...saved,
      removed: removed === undefined ? null : automationFrom(removed, null),
    };
  },
};
