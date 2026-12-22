// The adapter calls only these functions of Actual's library, each read
// to change nothing (the headers of the modules that call them say
// where). A new one is added here on purpose, after reading it.

import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

/** Opening and closing a budget, and signing out of it: local.ts only. */
const LIFECYCLE = ["init", "downloadBudget"];
const READS = [
  "aqlQuery",
  "getAccounts",
  "getBudgetMonth",
  "getBudgetMonths",
  "getCategoryGroups",
  "getPayees",
  "getPreferences",
  "getScheduleDates",
  "q",
];
/** Messages sent past the API's functions: local.ts says why each. */
const MESSAGES = ["close-budget", "save-prefs", "subscribe-set-token"];

/** The one way in: under one name, every use can be found. */
const IMPORT = 'import * as api from "@actual-app/api";';

/**
 * What is left of the library in a module once everything allowed is
 * taken out of it: any other spelling of a call leaves something, so a
 * new one fails here until it is allowed, instead of passing unseen.
 */
function leftOver(name: string, source: string): string[] {
  const opens = name === "local.ts";
  const calls = [...READS, ...(opens ? LIFECYCLE : [])].join("|");
  const messages = opens ? MESSAGES.join("|") : "(?!)";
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

const modules = readdirSync(new URL(".", import.meta.url))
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
  for (const message of MESSAGES) expect(all).toContain(`send("${message}"`);
});

it.each([
  "await api.createPayee({ name });",
  "await api?.createPayee({ name });",
  'await api["createPayee"]({ name });',
  "const lib = { ...api };",
  "const { createPayee } = api;",
  "await (api as Api).sync();",
  "await api.getAccountsAndMore();",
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
