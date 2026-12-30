import { describe, expect, it } from "vitest";
import { unusedFiles } from "./archive-files.js";

/** What is left out of a tree of files, each given with its text. */
const leftOut = (tree: Record<string, string>) =>
  unusedFiles(Object.keys(tree), (path) => tree[path] ?? "");

describe("a package", () => {
  it("stays when the program names it, or one that stays does", () => {
    const tree = {
      "dist/index.js": `import { a } from "a"; import("@s/b/deep");`,
      "node_modules/a/index.cjs": "require('c')",
      "node_modules/@s/b/deep.mjs": "",
      "node_modules/c/index.js": "",
    };
    expect(leftOut(tree)).toEqual([]);
  });

  it("goes when only its own files, or others that go, name it", () => {
    const tree = {
      "dist/index.js": `import "a"; // b is elsewhere`,
      "node_modules/a/index.js": "",
      "node_modules/b/index.js": `require("b"); require("c")`,
      "node_modules/c/index.js": `require("b")`,
    };
    expect(leftOut(tree)).toEqual([
      "node_modules/b/index.js",
      "node_modules/c/index.js",
    ]);
  });

  it("stays inside another by its own name, and goes with its own", () => {
    const tree = {
      "dist/index.js": `import "a";`,
      "node_modules/a/index.js": `require("b")`,
      "node_modules/a/node_modules/b/index.js": "",
      "node_modules/a/node_modules/c/index.js": "",
    };
    expect(leftOut(tree)).toEqual(["node_modules/a/node_modules/c/index.js"]);
  });

  it("leaves its licence and its package.json when it goes", () => {
    const tree = {
      "dist/index.js": "",
      "node_modules/a/index.js": "",
      "node_modules/a/LICENSE": "",
      "node_modules/a/package.json": "",
      "node_modules/a/deps/LICENCE.txt": "",
    };
    expect(leftOut(tree)).toEqual(["node_modules/a/index.js"]);
  });
});

it("leaves out what Node never loads, in a package that stays", () => {
  const sqlite = "node_modules/better-sqlite3";
  const tree = {
    "dist/index.js": `import "better-sqlite3";`,
    [`${sqlite}/lib/index.js`]: "",
    [`${sqlite}/prebuilds/darwin-arm64.node`]: "",
    [`${sqlite}/prebuilds/linux-x64.node`]: "",
    [`${sqlite}/prebuilds/linuxmusl-x64.node`]: "",
    [`${sqlite}/prebuilds/win32-x64.node`]: "",
    [`${sqlite}/deps/sqlite3.c`]: "",
    [`${sqlite}/lib/index.js.map`]: "",
    [`${sqlite}/lib/index.d.ts`]: "",
    "node_modules/.modules.yaml": "",
  };
  expect(leftOut(tree)).toEqual([
    `${sqlite}/prebuilds/linuxmusl-x64.node`,
    `${sqlite}/prebuilds/win32-x64.node`,
    `${sqlite}/deps/sqlite3.c`,
    `${sqlite}/lib/index.js.map`,
    `${sqlite}/lib/index.d.ts`,
    "node_modules/.modules.yaml",
  ]);
});
