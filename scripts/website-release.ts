// Whether a release's docs go on the website: only the newest full release's
// do. A pre-release's describe what npm and the image don't give by default,
// and a patch to an older minor would put older docs back (decision 0043).
//
// Run by .github/workflows/website.yml, on Node alone; prints true or false:
//   git ls-remote --tags origin | node scripts/website-release.ts v0.8.0
// Fails on what isn't a release's tag.

import { readFileSync } from "node:fs";
import { compare, parse, parseRelease, tagsIn } from "./release-tag.ts";

/** Whether `tag` is a full release and none of `gitTags` is a newer one. */
export function isNewest(tag: string, gitTags: readonly string[]): boolean {
  const version = parseRelease(tag);
  if (version.pre !== undefined) return false;
  return gitTags.every((other) => {
    const release = parse(other);
    return (
      release === null ||
      release.pre !== undefined ||
      compare(release, version) <= 0
    );
  });
}

if (import.meta.main) {
  const [tag = ""] = process.argv.slice(2);
  const newest = isNewest(tag, tagsIn(readFileSync(0, "utf8")));
  process.stdout.write(`${newest}\n`);
}
