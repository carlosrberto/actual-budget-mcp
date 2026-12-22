// Which tags a release's image gets: its exact version, and its minor
// one (`0.1`) only when it is the newest release of that minor. A
// pre-release never moves the minor tag, and neither does an older
// release whose job runs late, or again (decision 0013).
//
// And whether the image may be made at all: never when its exact tag
// already names one. Made again it would have another digest, and the one
// people pinned would lose its tag, then be pruned.
//
// Run by .github/workflows/image.yml, on Node alone:
//   node scripts/image-tags.ts check v0.1.2 < the image tags published
//   git ls-remote --tags origin | node scripts/image-tags.ts choose v0.1.2
// `choose` prints one tag a line. Both fail on what isn't a release's tag.

import { readFileSync } from "node:fs";

interface Version {
  readonly major: number;
  readonly minor: number;
  readonly patch: number;
  readonly pre: string | undefined;
}

// No build metadata (`+…`): an image tag can't hold it.
const RELEASE_TAG =
  /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z.-]+))?$/;

function parse(tag: string): Version | null {
  const match = RELEASE_TAG.exec(tag);
  if (match === null) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    pre: match[4],
  };
}

function parseRelease(tag: string): Version & { readonly exact: string } {
  const version = parse(tag);
  if (version === null) {
    throw new Error("Not a release's tag: it must look like v1.2.3.");
  }
  return { ...version, exact: tag.slice(1) };
}

/** Throws unless the release `tag` has no image yet among those published. */
export function checkUnpublished(
  tag: string,
  published: readonly string[],
): void {
  const { exact } = parseRelease(tag);
  if (published.includes(exact)) {
    throw new Error(
      `${exact} already names an image, which is never replaced: release a new version.`,
    );
  }
}

/** The image tags for the release `tag`, given every git tag there is. */
export function imageTags(tag: string, gitTags: readonly string[]): string[] {
  const { major, minor, patch, pre, exact } = parseRelease(tag);
  const newer = gitTags.some((other) => {
    const release = parse(other);
    return (
      release !== null &&
      release.pre === undefined &&
      release.major === major &&
      release.minor === minor &&
      release.patch > patch
    );
  });
  return pre !== undefined || newer ? [exact] : [exact, `${major}.${minor}`];
}

/** The tag names in what `git ls-remote --tags` prints. */
export function tagsIn(lsRemote: string): string[] {
  return lsRemote
    .split("\n")
    .flatMap((line) => /\trefs\/tags\/(.+)$/.exec(line)?.[1] ?? []);
}

/** Runs a command over its standard input; returns what to print. */
export function run(args: readonly string[], input: string): string {
  const [command, tag = ""] = args;
  if (command === "check") {
    checkUnpublished(tag, input.split("\n"));
    return "";
  }
  if (command === "choose") {
    return `${imageTags(tag, tagsIn(input)).join("\n")}\n`;
  }
  throw new Error("Unknown command: check or choose.");
}

if (import.meta.main) {
  process.stdout.write(run(process.argv.slice(2), readFileSync(0, "utf8")));
}
