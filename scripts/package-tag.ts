// Which of npm's dist-tags a release's package gets, the name people
// install it by when they give no version (decision 0032):
//
// - `latest`, what npm installs by default: the newest release;
// - `next`: a pre-release newer than every other tag;
// - `older`: what is published after a newer one, which must not take `latest`
//   or `next` back. npm has no way to give a version no tag at all.
//
// A pre-release doesn't hold a release back from `latest`. A release does
// hold back a pre-release from before it: `next` is never behind `latest`.
//
// Newest among git's tags, not npm's versions: a release has its tag before
// its package, so an older one published in between, by hand, doesn't take
// `latest` for as long as that lasts.
//
// And whether to go on at all: never when npm has that version, which it
// never replaces.
//
// Run by .github/workflows/package.yml, on Node alone:
//   npm view <name> versions --json | node scripts/package-tag.ts check v0.1.2
//   git ls-remote --tags origin | node scripts/package-tag.ts choose v0.1.2

import { readFileSync } from "node:fs";
import { compare, parse, parseRelease, tagsIn } from "./release-tag.ts";

/** Throws unless the release `tag` isn't among the versions on npm. */
export function checkUnpublished(
  tag: string,
  published: readonly string[],
): void {
  const { exact } = parseRelease(tag);
  if (published.includes(exact)) {
    throw new Error(
      `${exact} is on npm, so there is nothing to publish. npm never replaces a version: a change needs a new one.`,
    );
  }
}

/** The dist-tag for the release `tag`, given every git tag there is. */
export function packageTag(
  tag: string,
  gitTags: readonly string[],
): "latest" | "next" | "older" {
  const version = parseRelease(tag);
  const isPre = version.pre !== undefined;
  const newer = gitTags.some((other) => {
    const release = parse(other);
    return (
      release !== null &&
      (isPre || release.pre === undefined) &&
      compare(release, version) > 0
    );
  });
  if (newer) return "older";
  return isPre ? "next" : "latest";
}

/** `npm view … versions --json` prints a list, or a lone version by itself. */
export function versionsIn(json: string): string[] {
  const parsed: unknown = JSON.parse(json);
  const versions = Array.isArray(parsed) ? parsed : [parsed];
  if (!versions.every((version) => typeof version === "string")) {
    throw new Error("npm didn't answer with a list of versions.");
  }
  return versions;
}

/** Runs a command over its standard input; returns what to print. */
export function run(args: readonly string[], input: string): string {
  const [command, tag = ""] = args;
  if (command === "check") {
    checkUnpublished(tag, versionsIn(input));
    return "";
  }
  if (command === "choose") return `${packageTag(tag, tagsIn(input))}\n`;
  throw new Error("Unknown command: check or choose.");
}

if (import.meta.main) {
  process.stdout.write(run(process.argv.slice(2), readFileSync(0, "utf8")));
}
