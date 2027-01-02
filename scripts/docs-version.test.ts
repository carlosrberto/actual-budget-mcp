import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  nameVersion,
  pagesIn,
  updatePages,
  versionOf,
} from "./docs-version.js";

describe("nameVersion", () => {
  it.each([
    ["ghcr.io/o/actual-budget-mcp:0.1", "ghcr.io/o/actual-budget-mcp:0.12"],
    ["actual-budget-mcp:0.1.9 \\", "actual-budget-mcp:0.12.3 \\"],
    ["@o/actual-budget-mcp@0.1.9", "@o/actual-budget-mcp@0.12.3"],
    ["| `actual-budget-mcp@0.1` |", "| `actual-budget-mcp@0.12` |"],
    ["Use actual-budget-mcp:0.1.", "Use actual-budget-mcp:0.12."],
  ])("names the version in %s, as long as it was", (line, named) => {
    expect(nameVersion(line, "0.12.3")).toBe(named);
  });

  it("changes every one in a text, and nothing else", () => {
    const text = "actual-budget-mcp:0.1 and actual-budget-mcp:0.1.0, not 0.1";
    expect(nameVersion(text, "1.2.3")).toBe(
      "actual-budget-mcp:1.2 and actual-budget-mcp:1.2.3, not 0.1",
    );
  });

  it.each([
    "reverse_proxy actual-budget-mcp:8080 {",
    "actual-budget-mcp@latest",
    "actual-budget-mcp@x.y.z",
    "actual-budget-mcp:0.1.0-rc.1",
    "keycloak:26.8.4",
  ])("leaves %s", (text) => {
    expect(nameVersion(text, "0.12.3")).toBe(text);
  });

  it("leaves all of it for a pre-release", () => {
    const text = "actual-budget-mcp:0.1";
    expect(nameVersion(text, "0.12.0-rc.1")).toBe(text);
  });
});

describe("the pages", () => {
  let root: string;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "docs-version-"));
    mkdirSync(join(root, "docs", "setup"), { recursive: true });
    mkdirSync(join(root, "docs", "decisions"));
    writeFileSync(join(root, "package.json"), '{ "version": "0.12.0" }');
    writeFileSync(join(root, "README.md"), "Nothing here.\n");
    writeFileSync(
      join(root, "docs", "setup", "a.md"),
      "actual-budget-mcp:0.11\n",
    );
    writeFileSync(
      join(root, "docs", "decisions", "0001.md"),
      "actual-budget-mcp:0.11\n",
    );
  });
  afterEach(() => rmSync(root, { recursive: true }));

  it("are the README and the docs, without the decision records", () => {
    writeFileSync(join(root, "docs", "decisions-x.md"), "");
    expect(pagesIn(root)).toEqual([
      "README.md",
      join("docs", "decisions-x.md"),
      join("docs", "setup", "a.md"),
    ]);
  });

  it("changes the pages that name another version, once", () => {
    const page = join("docs", "setup", "a.md");
    expect(updatePages(root)).toEqual([page]);
    expect(readFileSync(join(root, page), "utf8")).toBe(
      "actual-budget-mcp:0.12\n",
    );
    expect(updatePages(root)).toEqual([]);
  });

  it("leaves the decision records, which are history", () => {
    updatePages(root);
    expect(
      readFileSync(join(root, "docs", "decisions", "0001.md"), "utf8"),
    ).toBe("actual-budget-mcp:0.11\n");
  });
});

// On main the docs name the newest release, and in a release PR the one it
// makes: this is what stops one whose docs weren't changed.
describe("this repository's docs", () => {
  const root = join(import.meta.dirname, "..");

  it("name a version in a form that is found", () => {
    const guide = readFileSync(join(root, "docs", "container.md"), "utf8");
    expect(nameVersion(guide, "999.0.0")).toContain("actual-budget-mcp:999.0");
  });

  // Without its scope, the package on npm is somebody else's.
  it.each(pagesIn(root))("%s names the package with its scope", (page) => {
    const text = readFileSync(join(root, page), "utf8");
    expect(text).not.toMatch(
      /(?<!@carlosrberto\/)actual-budget-mcp@(latest|\d)/,
    );
  });

  it.each(pagesIn(root))("%s names package.json's version", (page) => {
    const text = readFileSync(join(root, page), "utf8");
    expect(nameVersion(text, versionOf(root))).toBe(text);
  });
});
