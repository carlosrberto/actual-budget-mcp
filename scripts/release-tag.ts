// A release's git tag, `v1.2.3` or `v1.2.3-rc.1`, and git's list of them:
// what choosing the image's tags and the package's have in common.
//
// Imported with its `.ts`: the workflows run these scripts on Node alone,
// which finds a file only by its real name.

export interface Version {
  readonly major: number;
  readonly minor: number;
  readonly patch: number;
  readonly pre: string | undefined;
}

// No build metadata (`+…`): an image tag can't hold it.
const RELEASE_TAG =
  /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z.-]+))?$/;

/** The version a release's tag says, or null for any other tag. */
export function parse(tag: string): Version | null {
  const match = RELEASE_TAG.exec(tag);
  if (match === null) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    pre: match[4],
  };
}

/** The same for a tag that must be a release's: throws if it isn't. */
export function parseRelease(
  tag: string,
): Version & { readonly exact: string } {
  const version = parse(tag);
  if (version === null) {
    throw new Error("Not a release's tag: it must look like v1.2.3.");
  }
  return { ...version, exact: tag.slice(1) };
}

/** The tag names in what `git ls-remote --tags` prints. */
export function tagsIn(lsRemote: string): string[] {
  return lsRemote
    .split("\n")
    .flatMap((line) => /\trefs\/tags\/(.+)$/.exec(line)?.[1] ?? []);
}

/** Positive if `a` is the newer, by semver's rules (semver.org, 11). */
export function compare(a: Version, b: Version): number {
  return (
    a.major - b.major ||
    a.minor - b.minor ||
    a.patch - b.patch ||
    comparePre(a.pre, b.pre)
  );
}

/** `1.0.0-rc.2` is before `1.0.0-rc.10`, and both before `1.0.0`. */
function comparePre(a: string | undefined, b: string | undefined): number {
  if (a === undefined || b === undefined) {
    return Number(a === undefined) - Number(b === undefined);
  }
  const [left, right] = [a.split("."), b.split(".")];
  for (const [index, part] of left.entries()) {
    const other = right[index];
    if (other === undefined) return 1; // the same so far, and longer
    if (part !== other) return comparePart(part, other);
  }
  return left.length - right.length;
}

/** Numbers as numbers, and before any text. */
function comparePart(a: string, b: string): number {
  const [aNumber, bNumber] = [/^\d+$/.test(a), /^\d+$/.test(b)];
  if (aNumber && bNumber) return Number(a) - Number(b);
  if (aNumber !== bNumber) return aNumber ? -1 : 1;
  return a < b ? -1 : 1;
}
