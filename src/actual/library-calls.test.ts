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

const modules = readdirSync(new URL(".", import.meta.url))
  .filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"))
  .map((name) => ({
    name,
    // Without comments, which name functions they don't call.
    code: readFileSync(new URL(name, import.meta.url), "utf8")
      .replace(/\/\*.*?\*\//gs, "")
      .replace(/^\s*\/\/.*$/gm, ""),
  }));
const found = (code: string, pattern: RegExp) => [
  ...new Set([...code.matchAll(pattern)].map((match) => match[1] ?? "")),
];

it.each(modules)("$name calls nothing else of the library", (module) => {
  const { name, code } = module;
  // One way in, so that `api.` finds every use.
  const imports = found(code, /(import[^;]*?from "@actual-app\/api[^"]*")/g);
  for (const statement of imports) {
    expect(statement).toBe('import * as api from "@actual-app/api"');
  }
  const allowed = name === "local.ts" ? [...LIFECYCLE, ...READS] : READS;
  const typeless = code.replace(/typeof api\.\w+/g, "");
  expect(
    found(typeless, /\bapi\s*\.\s*(\w+)/g).filter(
      (call) => !allowed.includes(call),
    ),
  ).toEqual([]);
  expect(typeless).not.toMatch(/\bapi\s*(\[|,|\)|;)/);
  const sent = found(code, /\.send\(\s*("[^"]*"|[^"\s)]+)/g);
  const known = name === "local.ts" ? MESSAGES.map((m) => `"${m}"`) : [];
  expect(sent.filter((message) => !known.includes(message))).toEqual([]);
});

it("finds the calls it is about", () => {
  const all = modules.flatMap(({ code }) => found(code, /\bapi\.(\w+)/g));
  for (const call of [...LIFECYCLE, ...READS]) expect(all).toContain(call);
});
