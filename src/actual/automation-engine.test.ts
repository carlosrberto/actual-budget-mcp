// Budget automations are experimental in Actual, and used here through
// commands it documents nowhere (decision 0046). This reads the installed
// library's own text for what was relied on, so that an update of it fails
// here, saying what changed, before anything runs. That the numbers are right
// is test/e2e/automations-contract.test.ts's to say, against a real Actual.

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { KIND_OF_TYPE } from "./automation-terms.js";

const text = readFileSync(
  createRequire(import.meta.url).resolve("@actual-app/api"),
  "utf8",
);
const REVIEW =
  "read Actual's new code, then src/actual/automation*.ts and decision 0046";

/** From one text to another after it: a function of the bundle. */
function part(what: string, from: string, to: string): string {
  const start = text.indexOf(from);
  const end = text.indexOf(to, start + from.length);
  expect(start, `${what} is gone from Actual's library: ${REVIEW}`).not.toBe(
    -1,
  );
  expect(end, `${what} has another shape: ${REVIEW}`).not.toBe(-1);
  return text.slice(start, end);
}

it.each([
  ["budget/set-category-automations", "storeTemplates"],
  ["budget/dry-run-category-template", "dryRunCategoryTemplate"],
  ["budget/apply-multiple-templates", "applyMultipleCategoryTemplates"],
  ["budget/get-category-automations", "getTemplatesForCategory"],
])("has the command %s, run by %s", (command, run) => {
  const [line = ""] = text
    .split("\n")
    .filter((it) => it.includes(`method("${command}"`));
  expect(line, `Actual has no command ${command} any more: ${REVIEW}`).not.toBe(
    "",
  );
  expect(line, `${command} is run by other code: ${REVIEW}`).toMatch(
    new RegExp(`\\b${run}\\b`),
  );
});

it("runs the types of automation known here, and no other", () => {
  const engine = part(
    "The engine that runs automations",
    "async runTemplatesForPriority(",
    "redistributeBatch(",
  );
  const run = [...engine.matchAll(/case "([^"]+)":/g)].map(([, type]) => type);
  // These three are taken apart from the rest, by their own code.
  const apart = ["limit", "remainder", "goal"];
  expect(
    [...run, ...apart].sort(),
    `Actual runs other types of automation: name them in KIND_OF_TYPE, and ${REVIEW}`,
  ).toEqual(Object.keys(KIND_OF_TYPE).sort());
});

it("stores a category's list whole, and what is budgeted never", () => {
  const store = part(
    "storeTemplates",
    "async function storeTemplates(",
    "\n}\n",
  );
  for (const said of [
    "{ categoriesWithTemplates, source, month }",
    "goal_def: templates.length > 0 ? JSON.stringify(templates) : null",
    "template_settings: { source }",
    "if (cleanup !== void 0)",
  ]) {
    expect(store, `Actual stores automations otherwise: ${REVIEW}`).toContain(
      said,
    );
  }
  expect(store, `Storing now budgets: ${REVIEW}`).not.toMatch(/setBudgets?\(/);
});

it("writes the notes' automations of the whole budget before it applies", () => {
  // Why applying is only tried in a copy that is thrown away.
  const apply = part(
    "applyMultipleCategoryTemplates",
    "async function applyMultipleCategoryTemplates(",
    "\n}\n",
  );
  expect(apply, `Applying works otherwise: ${REVIEW}`).toContain(
    "await storeNoteTemplates();",
  );
  expect(apply, `Applying works otherwise: ${REVIEW}`).toContain(
    "processTemplate(month, true,",
  );
});

it("takes one limit in a category, wherever it is, and works it out as known here", () => {
  // Read by src/actual/automation-list.ts and refillTerms, and said to the
  // person by the tools (decision 0050).
  const limits = part(
    "The check of a limit",
    "\tcheckLimit(templates) {",
    "\n\t}\n",
  );
  for (const [what, said] of [
    [
      "is looked for in other types",
      't.type === "simple" || t.type === "periodic" || t.type === "limit" || t.type === "remainder"',
    ],
    ["inside another automation is another field", "template.limit"],
    ["may be there twice", 'if (this.limitCheck) throw new Error("Only one'],
    ["by the week needs no `start`", 'limitDef.period === "weekly"'],
    ["by the week needs no `start`", "if (!limitDef.start) throw"],
    [
      "counts its weeks otherwise",
      "if (week >= this.month) this.limitAmount += baseLimit",
    ],
    ["counts its weeks otherwise", "week = addWeeks(week, 1)"],
    [
      "by the month is another amount",
      'limitDef.period === "monthly") this.limitAmount = amountToInteger(limitDef.amount)',
    ],
    [
      "keeps what is over by another field than `hold`",
      "this.limitHold = limitDef.hold ? true : false",
    ],
    [
      "is met at another leftover",
      "if (this.fromLastMonth >= this.limitAmount)",
    ],
    [
      "takes out another amount",
      "this.limitExcess = this.fromLastMonth - this.limitAmount",
    ],
    ["takes out another amount", "this.toBudgetAmount = -this.limitExcess"],
  ] as const) {
    expect(limits, `A limit now ${what}: ${REVIEW}, and 0050`).toContain(said);
  }
});

it("refills to the limit less what was left over", () => {
  expect(
    part("The refill", "static runRefill(", "\n\t}\n"),
    `A refill budgets another amount: ${REVIEW}, and 0050`,
  ).toContain(
    "return templateContext.limitAmount - templateContext.fromLastMonth",
  );
  expect(
    part(
      "What was left over",
      "static async init(templates, category",
      "\n\t}\n",
    ),
    `Another leftover is counted, or in a tracking budget too: ${REVIEW}, and 0050`,
  ).toContain(
    "if (fromLastMonth < 0 && !carryover || category.is_income || isTrackingBudget() && !carryover) fromLastMonth = 0",
  );
});

it("looks at no experimental feature's setting, as its app does", () => {
  expect(
    text.includes("goalTemplates"),
    `The library now looks at the feature's setting: ${REVIEW}`,
  ).toBe(false);
});
