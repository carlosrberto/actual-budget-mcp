// Which tags a release's image gets: its exact version, and its minor
// one (`0.1`) only when it is the newest release of that minor. A
// pre-release never moves the minor tag, and neither does an older
// release whose job runs late, or again (decision 0013).
//
// Run by .github/workflows/image.yml, on Node alone:
//   git ls-remote --tags origin | node scripts/image-tags.ts v0.1.2
// It prints one tag a line, and fails on what isn't a release's tag.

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

/** The image tags for the release `tag`, given every git tag there is. */
export function imageTags(tag: string, gitTags: readonly string[]): string[] {
  const version = parse(tag);
  if (version === null) {
    throw new Error("Not a release's tag: it must look like v1.2.3.");
  }
  const { major, minor, patch, pre } = version;
  const exact = tag.slice(1);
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

if (import.meta.main) {
  const tags = imageTags(
    process.argv[2] ?? "",
    tagsIn(readFileSync(0, "utf8")),
  );
  process.stdout.write(`${tags.join("\n")}\n`);
}
