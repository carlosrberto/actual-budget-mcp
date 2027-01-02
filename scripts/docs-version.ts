// The version the docs name, in an image's tag (`actual-budget-mcp:0.1`) or a
// package's (`actual-budget-mcp@0.1.2`). The release PR has the docs name the
// version it releases, so nobody does it by hand (decision 0056).
//
// release-please can't: it replaces whole versions only, `0.1.2` and not
// `0.1`, on lines with a marker, which inside an example people would copy
// (src/updaters/generic.ts, at 17.13.1).
//
// Run by .github/workflows/release.yml, on Node alone, over the release PR's
// files in another folder; prints each file it changed:
//   node scripts/docs-version.ts ../release-pr

import { globSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseRelease } from "./release-tag.ts";

// A port (`actual-budget-mcp:8080`) has no dot, so it isn't one.
const NAMED = /(actual-budget-mcp[:@])\d+\.\d+(\.\d+)?(?![\w.-]*\w)/g;

/**
 * `text` with `version` wherever it names one, as long as it was: `0.1` or
 * `0.1.2`. For a pre-release, unchanged: the docs are the full releases', and
 * a pre-release has no minor tag.
 */
export function nameVersion(text: string, version: string): string {
  const { major, minor, patch, pre } = parseRelease(`v${version}`);
  if (pre !== undefined) return text;
  return text.replace(NAMED, (_, name: string, exact?: string) => {
    const short = `${name}${major}.${minor}`;
    return exact === undefined ? short : `${short}.${patch}`;
  });
}

/** The pages that say how things are now: decision records are history. */
export function pagesIn(root: string): string[] {
  const docs = globSync("docs/**/*.md", { cwd: root });
  return ["README.md", ...docs]
    .filter((page) => !page.startsWith(join("docs", "decisions", "/")))
    .sort();
}

/** The version in `root`'s package.json. */
export function versionOf(root: string): string {
  const { version } = JSON.parse(
    readFileSync(join(root, "package.json"), "utf8"),
  ) as { version: string };
  return version;
}

/** Has `root`'s pages name its package.json's version; the ones changed. */
export function updatePages(root: string): string[] {
  const version = versionOf(root);
  return pagesIn(root).filter((page) => {
    const path = join(root, page);
    const text = readFileSync(path, "utf8");
    const updated = nameVersion(text, version);
    if (updated === text) return false;
    writeFileSync(path, updated);
    return true;
  });
}

if (import.meta.main) {
  const [root] = process.argv.slice(2);
  if (root === undefined) throw new Error("Name the folder to update.");
  for (const page of updatePages(root)) process.stdout.write(`${page}\n`);
}
