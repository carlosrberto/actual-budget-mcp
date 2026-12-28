// The pages that list the tools list every one: whoever adds a tool adds its
// row to the README and to docs/tools.md, and one that is gone leaves both.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { silentLog } from "../log/index.js";
import { toolsFor } from "./index.js";
import { listBudgets } from "./list-budgets.js";

/** Reads and changes alike, and the one for several budgets. */
const REGISTERED = [
  listBudgets([]),
  ...toolsFor({
    budget: { edit: () => Promise.reject(new Error("not opened")) },
    log: silentLog,
  }),
].map(({ name }) => name);

/** The tools that have a row of their own in a page's tables. */
function listedIn(page: string): string[] {
  const text = readFileSync(new URL(`../../${page}`, import.meta.url), "utf8");
  return [...text.matchAll(/^\| `([a-z]+(?:_[a-z]+)+)` \|/gm)].map(
    (row) => row[1] ?? "",
  );
}

describe.each(["README.md", "docs/tools.md"])("%s", (page) => {
  it.each(REGISTERED)("has a row for %s", (name) => {
    expect(listedIn(page)).toContain(name);
  });

  it("lists each tool once, and none that isn't registered", () => {
    expect(listedIn(page).sort()).toEqual([...REGISTERED].sort());
  });
});
