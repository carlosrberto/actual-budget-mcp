// Makes the archive that Homebrew installs (decision 0049): the compiled
// server and its production dependencies, exactly as pnpm-lock.yaml pins them,
// for macOS and Linux at once.
//
// Run after `pnpm build`, by .github/workflows/homebrew.yml or by hand, with
// the pinned pnpm in PATH:
//   node scripts/archive.ts actual-budget-mcp-0.9.1.tar.gz
//
// The dependencies are installed again in a folder of their own, so this
// one's node_modules stays as it is. `hoisted` gives plain folders, where
// pnpm's own way is links into a store.

import { execFileSync } from "node:child_process";
import {
  cpSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmdirSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { unusedFiles } from "./archive-files.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SHIPPED = ["dist", "LICENSE", "package.json"];
/** What pnpm needs to install, and nothing after that. */
const FOR_PNPM = ["pnpm-lock.yaml", "pnpm-workspace.yaml"];

function installInto(folder: string): void {
  execFileSync(
    "pnpm",
    [
      "install",
      "--prod",
      "--frozen-lockfile",
      // None is needed, and none should run where a release is made.
      "--ignore-scripts",
      "--config.node-linker=hoisted",
      // Where pnpm can, it links each file to its store: two files that are the
      // same would then be one, and the archive would have a link.
      "--config.package-import-method=copy",
    ],
    { cwd: folder, stdio: ["ignore", "inherit", "inherit"] },
  );
}

/** Everything in `folder` that isn't itself a folder. */
function filesIn(folder: string): string[] {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => !entry.isDirectory())
    .map((entry) => join(entry.parentPath, entry.name).slice(folder.length + 1))
    .sort();
}

/** Removes the folders with nothing left in them; true if `folder` is one. */
function removeEmpty(folder: string): boolean {
  const left = readdirSync(folder).filter((name) => {
    const path = join(folder, name);
    return !(lstatSync(path).isDirectory() && removeEmpty(path));
  });
  if (left.length === 0) rmdirSync(folder);
  return left.length === 0;
}

function removeUnused(folder: string): void {
  const read = (path: string) => readFileSync(join(folder, path), "utf8");
  for (const path of unusedFiles(filesIn(folder), read)) {
    rmSync(join(folder, path));
  }
  removeEmpty(folder);
}

export function makeArchive(out: string): void {
  const { version } = JSON.parse(
    readFileSync(join(ROOT, "package.json"), "utf8"),
  ) as { version: string };
  const root = mkdtempSync(join(tmpdir(), "archive-"));
  // Homebrew goes into an archive's one folder by itself.
  const name = `actual-budget-mcp-${version}`;
  const folder = join(root, name);
  try {
    mkdirSync(folder);
    for (const path of [...SHIPPED, ...FOR_PNPM]) {
      cpSync(join(ROOT, path), join(folder, path), { recursive: true });
    }
    installInto(folder);
    for (const path of FOR_PNPM) rmSync(join(folder, path));
    removeUnused(folder);
    execFileSync("tar", ["--no-xattrs", "-czf", out, "-C", root, name], {
      stdio: ["ignore", "inherit", "inherit"],
      // Without these two, macOS puts its own notes on files in it.
      env: { ...process.env, COPYFILE_DISABLE: "1" },
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  const [out] = process.argv.slice(2);
  if (out === undefined) throw new Error("Name the archive to make.");
  makeArchive(resolve(out));
}
