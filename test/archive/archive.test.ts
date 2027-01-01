// The archive Homebrew installs, unpacked, against the seeded Actual: what
// only the archive can get wrong, mostly a file left out of it. The formula
// itself, which needs Homebrew, is tried by hand (test/README.md).

import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { context } from "../e2e/helpers.js";
import { envFor, startServer } from "../e2e/mcp.js";
import { checkStartsWithOwnTokens } from "../e2e/own-tokens.js";
import { checkServes } from "../package/serves.js";
import { archivedFiles } from "./archive.js";

const { userA, serverEntry } = context();
const folder = dirname(dirname(serverEntry));

interface Manifest {
  version: string;
  dependencies: Record<string, string>;
}
const manifestAt = (path: string) =>
  JSON.parse(readFileSync(path, "utf8")) as Manifest;
const repository = manifestAt(
  new URL("../../package.json", import.meta.url).pathname,
);

const top = `actual-budget-mcp-${repository.version}/`;
const files = archivedFiles();
const paths = files.map(({ path }) => path.slice(top.length));

describe("the archive", () => {
  it("has one folder, named by the version, with the server and no more", () => {
    expect(files.filter(({ path }) => !path.startsWith(top))).toEqual([]);
    expect(
      [...new Set(paths.map((path) => path.split("/")[0]))].sort(),
    ).toEqual(["LICENSE", "dist", "node_modules", "package.json"]);
    expect(paths).toContain("dist/worker.js");
    // Links could lead out of it.
    expect(files.filter(({ mode }) => !mode.startsWith("-"))).toEqual([]);
  });

  it("has the dependencies package.json pins, and none for development", () => {
    const installed = Object.keys(repository.dependencies).map((name) => [
      name,
      manifestAt(join(folder, "node_modules", name, "package.json")).version,
    ]);
    expect(Object.fromEntries(installed)).toEqual(repository.dependencies);
    expect(
      paths.filter((path) => /node_modules\/(typescript|vitest)\//.test(path)),
    ).toEqual([]);
  });

  it("has SQLite's binary for each system Homebrew runs on", () => {
    expect(paths.filter((path) => path.endsWith(".node")).sort()).toEqual(
      ["darwin-arm64", "darwin-x64", "linux-arm64", "linux-x64"].map(
        (system) => `node_modules/better-sqlite3/prebuilds/${system}.node`,
      ),
    );
  });
});

describe("unpacked", () => {
  const node = (...args: string[]) =>
    spawnSync(process.execPath, args, {
      env: { HOME: tmpdir() },
      encoding: "utf8",
    });

  it("serves over stdio, with no PATH and nothing but MCP on stdout", async () => {
    await checkServes(
      await startServer(
        { ...envFor(userA), PATH: "" },
        { run: { command: [process.execPath, serverEntry], cwd: tmpdir() } },
      ),
      repository.version,
    );
  });

  it("has `setup`, with the library that asks, and asks only in a terminal", () => {
    const { status, stdout, stderr } = node(serverEntry, "setup");
    expect([status, stdout]).toEqual([1, ""]);
    expect(stderr).toContain("it needs a terminal");
  });

  it("has every library the server loads over HTTP too", () => {
    // Loaded, not started: main.ts runs only when it is called.
    const load = `await import(${JSON.stringify(join(folder, "dist/main.js"))})`;
    const { status, stderr } = node("--input-type=module", "--eval", load);
    expect([status, stderr]).toEqual([0, ""]);
  });

  it("has the library that makes this server's own tokens, and what it needs", async () => {
    await checkStartsWithOwnTokens();
  });
});
