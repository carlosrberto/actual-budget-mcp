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
    budget: {
      read: () => Promise.reject(new Error("not opened")),
      edit: () => Promise.reject(new Error("not opened")),
    },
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

it("the website's home page counts the tools as docs/tools.md lists them", () => {
  const page = (path: string) =>
    readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
  const [, reads = "", writes = ""] = page("docs/tools.md").split(
    /^## (?:Read-only|Write) tools$/m,
  );
  const rows = (text: string) => text.match(/^\| `[a-z_]+` \|/gm)?.length ?? 0;
  const home = page("website/layouts/home.html");
  expect(home).toContain(
    `${rows(reads)} read-only tools and ${rows(writes)} write tools`,
  );
  expect(home).toContain(`See all ${REGISTERED.length} tools`);
  for (const [, name] of home.matchAll(/<dt><code>(\w+)<\/code>/g))
    expect(REGISTERED).toContain(name);
});

describe.each(["README.md", "docs/tools.md"])("%s", (page) => {
  it.each(REGISTERED)("has a row for %s", (name) => {
    expect(listedIn(page)).toContain(name);
  });

  it("lists each tool once, and none that isn't registered", () => {
    expect(listedIn(page).sort()).toEqual([...REGISTERED].sort());
  });
});
