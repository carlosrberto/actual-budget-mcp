// The adapter calls only these functions of Actual's library, each read
// to change nothing (the headers of the modules that call them say
// where). A new one is added here on purpose, after reading it.

import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

/** Opening and closing a budget, and signing out of it: local.ts's. */
const LIFECYCLE = ["init", "downloadBudget"];
const READS = [
  "getCategoryTemplateAmount",
  "getAccounts",
  "getBudgetMonth",
  "getBudgetMonths",
  "getCategoryGroups",
  "getPayees",
  "getPreferences",
  "getScheduleDates",
  "q",
];
/**
 * What else a module may call, and the messages it may send past the
 * API's functions; its header says why each. Any other module has the
 * reads alone.
 */
const ALLOWED: Readonly<
  Record<string, { calls: readonly string[]; messages: readonly string[] }>
> = {
  // Every query goes through `runQuery`, which makes its filters safe: Actual
  // puts an id in its SQL as it is.
  "query.ts": { calls: ["aqlQuery"], messages: [] },
  "local.ts": {
    calls: LIFECYCLE,
    messages: ["close-budget", "save-prefs", "subscribe-set-token"],
  },
  // Which budgets a key opens, with none open.
  "list-budgets.ts": {
    calls: ["init"],
    messages: ["get-remote-files", "subscribe-set-token"],
  },
  // The two modules of a change (decision 0019): one writes it in the
  // copy, for whichever kind it is, the other lets it leave. Reached only
  // through `openToEdit`.
  "changes.ts": {
    calls: [],
    messages: [
      "account-update",
      "budget/budget-amount",
      "budget/set-category-automations",
      "budget/transfer-category",
      "category-create",
      "category-delete",
      "category-group-create",
      "category-group-delete",
      "category-group-move",
      "category-group-update",
      "category-move",
      "category-update",
      "payee-create",
      "payees-merge",
      "rule-add",
      "rule-delete",
      "rule-update",
      "schedule/create",
      "schedule/skip-next-date",
      "schedule/update",
      "transactions-batch-update",
    ],
  },
  // Runs the rules over a row to be added: a change may come of it, so only
  // what makes one uses it.
  "rules-run.ts": { calls: ["getRules"], messages: ["rules-run"] },
  // Reads what each rule says, and runs none.
  "rules.ts": { calls: ["getRules"], messages: [] },
  // Counts the rules that name a category, and runs none.
  "category-use.ts": { calls: ["getRules"], messages: [] },
  // Works a list of automations out, and writes nothing.
  "automations.ts": {
    calls: [],
    messages: ["budget/dry-run-category-template"],
  },
  // Writes in the copy, also in categories nobody named: local.ts lets
  // nothing be done with it afterwards.
  "rehearse-automations.ts": {
    calls: [],
    messages: ["budget/apply-multiple-templates"],
  },
  "deliver-change.ts": {
    calls: ["sync"],
    messages: ["save-prefs", "subscribe-set-token"],
  },
};

/** The one way in: under one name, every use can be found. */
const IMPORT = 'import * as api from "@actual-app/api";';

/**
 * What is left of the library in a module once everything allowed is
 * taken out of it: any other spelling of a call leaves something, so a
 * new one fails here until it is allowed, instead of passing unseen.
 */
function leftOver(name: string, source: string): string[] {
  const allowed = ALLOWED[name] ?? { calls: [], messages: [] };
  const calls = [...READS, ...allowed.calls].join("|");
  const messages = allowed.messages.join("|") || "(?!)";
  const rest = source
    // Comments name functions they don't call.
    .replace(/^\s*\/\*.*?\*\//gms, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(IMPORT, "")
    // A kind of credential, not the library.
    .replaceAll('"api-key"', "")
    .replace(/\btypeof api\.\w+/g, "")
    .replace(new RegExp(`\\bapi\\s*\\.\\s*(${calls})\\b`, "g"), "")
    .replace(new RegExp(`\\.\\s*send\\(\\s*"(${messages})"`, "g"), "");
  return rest
    .split("\n")
    .filter((line) => /\bapi\b|\bsend\b|\bimport\s*\(|[rR]equire/.test(line))
    .map((line) => line.trim());
}

/** Every module of the adapter, the ones in its folders too. */
const modules = readdirSync(new URL(".", import.meta.url), { recursive: true })
  .map(String)
  .filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"))
  .map((name) => ({
    name,
    source: readFileSync(new URL(name, import.meta.url), "utf8"),
  }));

it.each(modules)("$name calls nothing else of the library", (module) => {
  expect(leftOver(module.name, module.source)).toEqual([]);
});

it("finds the calls it is about", () => {
  const all = modules.map(({ source }) => source).join("\n");
  for (const call of [...LIFECYCLE, ...READS]) {
    expect(all).toMatch(new RegExp(`\\bapi\\s*\\.\\s*${call}\\b`));
  }
  for (const [name, { calls, messages }] of Object.entries(ALLOWED)) {
    const source = modules.find((module) => module.name === name)?.source ?? "";
    for (const call of calls) expect(source).toContain(`api.${call}(`);
    for (const message of messages) {
      expect(source).toMatch(new RegExp(`send\\(\\s*"${message}"`));
    }
  }
});

it.each([
  "await api.createPayee({ name });",
  "await api?.createPayee({ name });",
  'await api["createPayee"]({ name });',
  "const lib = { ...api };",
  "const { createPayee } = api;",
  "await (api as Api).sync();",
  "await api.getAccountsAndMore();",
  "await api.aqlQuery(query);",
  'const other = await import("@actual-app/api");',
  "const other = await import(library);",
  'const other = createRequire(import.meta.url)("@actual-app/api");',
  'import { createPayee } from "@actual-app/api";',
  'export * from "@actual-app/api";',
  "const tell = lib.send.bind(lib);",
  "const { send } = lib;",
  'await lib["send"]("payee-create", {});',
  'await lib.send("payee-create", {});',
  "await lib.send(message, {});",
])("catches %s", (line) => {
  expect(leftOver("local.ts", `${IMPORT}\n${line}\n`)).toEqual([line]);
});

it("allows opening a budget, and messages, in local.ts only", () => {
  const lines = ["await api.init(config);", 'await lib.send("close-budget");'];
  expect(leftOver("local.ts", lines.join("\n"))).toEqual([]);
  expect(leftOver("query.ts", lines.join("\n"))).toEqual(lines);
});

it("allows a change, and sending it, each in its own module only", () => {
  const change = 'await lib.send("transactions-batch-update", { added });';
  const sync = "await api.sync();";
  const others = ["local.ts", "transactions.ts", "query.ts"];
  expect(leftOver("changes.ts", change)).toEqual([]);
  expect(leftOver("deliver-change.ts", sync)).toEqual([]);
  for (const name of [...others, "deliver-change.ts"]) {
    expect(leftOver(name, change)).toEqual([change]);
  }
  for (const name of [...others, "changes.ts"]) {
    expect(leftOver(name, sync)).toEqual([sync]);
  }
});

it("has no kind of change call the library itself", () => {
  const kinds = modules.filter(({ name }) => name.startsWith("change-kinds/"));
  expect(kinds.map(({ name }) => name)).toContain(
    "change-kinds/set-category.ts",
  );
  for (const { source } of kinds) {
    expect(source).not.toContain("@actual-app/api");
    expect(source).not.toMatch(/\bsend\b\s*\(/);
  }
});

it("has the rules run for a change alone", () => {
  const run = 'await lib.send("rules-run", { transaction });';
  expect(leftOver("rules-run.ts", run)).toEqual([]);
  expect(leftOver("transactions.ts", run)).toEqual([run]);
  // As a value: a type runs nothing.
  const using = (name: string) =>
    modules
      .filter(({ source }) =>
        new RegExp(`^import (?!type)[^;]*from "[./]+/${name}\\.js"`, "m").test(
          source,
        ),
      )
      .map((module) => module.name)
      .sort();
  expect(using("rules-run")).toEqual(["changes.ts", "schedule-link.ts"]);
  expect(using("schedule-link")).toEqual(["changes.ts"]);
});

it("has automations tried by local.ts alone, whose copy is spent by it", () => {
  const using = modules.filter(({ source }) =>
    source.includes('/rehearse-automations.js"'),
  );
  expect(using.map(({ name }) => name)).toEqual(["local.ts"]);
  expect(using[0]?.source).toMatch(
    /this\.#rehearsed = true;\s+return rehearseAutomations\(/,
  );
});

it("has the changes made and sent by local.ts alone, for openToEdit", () => {
  const using = modules.filter(({ source }) =>
    /from "[./]+\/(changes|deliver-change)\.js"/.test(source),
  );
  expect(using.map(({ name }) => name)).toEqual(["local.ts"]);
  const uses = using[0]?.source.match(/\b(createChanges|deliverChange)\(/g);
  expect(uses).toEqual(["createChanges(", "deliverChange("]);
});
