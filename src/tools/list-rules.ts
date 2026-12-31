// list_rules: the person's rules, which fill in and change new transactions,
// each in words, in the order Actual runs them (decision 0052).

import * as z from "zod";
import type { Rule } from "../actual/index.js";
import { fitting } from "./answer-size.js";
import { categoriesOf } from "./category-place.js";
import { defineTool, READS_ONLY } from "./define-tool.js";
import { namedInput, pick } from "./named.js";
import { nextOffsetSchema, pageInput, pageOf } from "./paging.js";
import { describeRule, ruleSchema } from "./rule-line.js";
import { contains } from "./text.js";

const input = z.strictObject({
  payee: namedInput("payee")
    .optional()
    .describe(
      "Only rules that have this payee in a condition or an action, by id or exact name. One that looks at the text the bank gave has no payee: find it with `search`.",
    ),
  category: namedInput("category")
    .optional()
    .describe("The same, for a category."),
  search: z
    .string()
    .min(1)
    .optional()
    .describe(
      "Only rules whose `text` contains this; upper or lower case and accents don't matter.",
    ),
  ...pageInput(50, 100),
});

const output = z.strictObject({
  rules: z.array(ruleSchema).describe("In the order Actual runs them."),
  total: z.int().describe("Every rule that matches, listed here or not."),
  nextOffset: nextOffsetSchema,
});

export type ListRulesOutput = z.infer<typeof output>;

/** The answer, from what the adapter read; `ids` are those a rule must name. */
export function describeRules(
  rules: readonly Rule[],
  ids: readonly string[],
  asked: Pick<z.output<typeof input>, "search" | "limit" | "offset">,
): z.input<typeof output> {
  const { search, offset } = asked;
  const matches = rules.filter(
    ({ text, named }) =>
      ids.every((id) => named.some((item) => item.id === id)) &&
      (search === undefined || contains(text, search)),
  );
  const page = pageOf(matches, asked).items.map(describeRule);
  // A rule may have hundreds of texts: a page is cut where it gets too long,
  // but never to nothing, as the next one would start there again.
  const listed = page.slice(0, Math.max(1, fitting(page, {}).length));
  const end = offset + listed.length;
  return {
    rules: listed.map((rule) => ({ ...rule })),
    total: matches.length,
    nextOffset: end < matches.length ? end : null,
  };
}

export const listRules = defineTool({
  name: "list_rules",
  title: "List rules",
  description:
    "Lists the person's rules in Actual, each in one line of words and with its parts: what a transaction must be, and what the rule then sets. Actual runs them on new transactions, imported or typed in, never on those there are. Filter by payee, category or text. Rules of schedules, and those with something that can't be changed from here, are listed too, and say so. A page at a time: `total` counts every match and `nextOffset` continues.",
  input,
  output,
  hints: READS_ONLY,
  run: (asked, { budget }) =>
    budget.read(async (reader) => {
      const { payee, category } = asked;
      const ids = [
        ...(payee === undefined
          ? []
          : [pick(await reader.payees(), payee, "payee").id]),
        ...(category === undefined
          ? []
          : [
              pick(
                categoriesOf(await reader.categoryGroups()),
                category,
                "category",
              ).id,
            ]),
      ];
      return describeRules(await reader.rules(), ids, asked);
    }),
});
