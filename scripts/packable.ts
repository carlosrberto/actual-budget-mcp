// Whether a release can be an npm package at all: not one from before the
// package, whose package.json has another name and is private. Refused here
// with its reason, and not by whatever fails first later on.
//
// Run by .github/workflows/package.yml, on Node alone, with the name in
// main's package.json, over the release's own:
//   git show <commit>:package.json | node scripts/packable.ts <name>

import { readFileSync } from "node:fs";

/** Throws unless `json`, a package.json, is of the public package `name`. */
export function checkPackable(name: string, json: string): void {
  const manifest = JSON.parse(json) as {
    name?: unknown;
    version?: unknown;
    private?: unknown;
  };
  if (manifest.name !== name || manifest.private === true) {
    throw new Error(
      `${manifest.version} can't be on npm: its package.json isn't of the public package ${name}. A release from before the package has an image only.`,
    );
  }
}

if (import.meta.main) {
  const [name = ""] = process.argv.slice(2);
  checkPackable(name, readFileSync(0, "utf8"));
}
