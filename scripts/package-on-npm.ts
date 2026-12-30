// Whether publishing a release's package worked, which npm's exit code alone
// can't tell: when an answer is slow or lost it sends the package again, and
// a version that went in the first time is then refused as already there. So
// npm is asked for the version, and its file compared with ours (decision
// 0048, whose table `outcome` is).
//
// Run by .github/workflows/package.yml, on Node alone, after `npm publish`:
//   node scripts/package-on-npm.ts <name> v0.1.2 package.tgz <dist-tag> <npm's exit code>
// The run's summary goes to stdout, and what to show on the run to stderr. It
// fails when the version isn't published, or can't be known to be.

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { parseRelease } from "./release-tag.ts";

const REGISTRY = "https://registry.npmjs.org";
const LOOKS = 10;
const PAUSE_MS = 10_000;

/** The JSON at a path of the registry; null when it isn't there. */
export type Ask = (path: string) => Promise<unknown>;

/** What npm has under the version: nothing it shows, our file, or another. */
export type Shown =
  | { readonly file: "none" | "other" }
  // Its dist-tags, or null when npm didn't say.
  | { readonly file: "ours"; readonly distTags: readonly string[] | null };

export interface Release {
  readonly name: string;
  readonly version: string;
  /** The dist-tag it was published with. */
  readonly distTag: string;
}

export interface Outcome {
  readonly passed: boolean;
  /** For the run's page, as GitHub's workflow commands; or nothing. */
  readonly message: string;
  /** For the run's summary, in Markdown; empty when it failed. */
  readonly summary: string;
}

/** The file's hash as npm keeps it, in a version's `dist.integrity`. */
export function integrityOf(file: Uint8Array): string {
  return `sha512-${createHash("sha512").update(file).digest("base64")}`;
}

/** Whether `published`, npm's document of a version, is of our file. */
export function isSameFile(published: unknown, integrity: string): boolean {
  const { dist } = published as { dist?: { integrity?: unknown } };
  if (typeof dist?.integrity !== "string") {
    throw new Error("npm didn't say which file the version is.");
  }
  return dist.integrity === integrity;
}

/** The names in npm's list of dist-tags that `version` has. */
export function tagsOf(distTags: unknown, version: string): string[] {
  return Object.entries(distTags ?? {})
    .filter(([, tagged]) => tagged === version)
    .map(([name]) => name);
}

/** Looks until npm shows the version. A question that fails is one look. */
export async function lookOnNpm(
  { name, version }: Pick<Release, "name" | "version">,
  integrity: string,
  ask: Ask,
  pause: () => Promise<unknown>,
): Promise<Shown> {
  // Not the package's whole document, which npm lets caches keep for 5
  // minutes; it says nothing of the kind about these two (2026-12-30).
  const escaped = name.replace("/", "%2f");
  for (let look = 1; look <= LOOKS; look++) {
    if (look > 1) await pause();
    try {
      const published = await ask(`/${escaped}/${version}`);
      if (published === null) continue;
      if (!isSameFile(published, integrity)) return { file: "other" };
    } catch {
      continue;
    }
    // Only for the summary: without an answer the version is still there.
    const distTags = await ask(`/-/package/${escaped}/dist-tags`).then(
      (tags) => tagsOf(tags, version),
      () => null,
    );
    return { file: "ours", distTags };
  }
  return { file: "none" };
}

/** Whether it worked, given how npm ended and what it shows, and what to say. */
export function outcome(
  release: Release,
  accepted: boolean,
  shown: Shown,
): Outcome {
  const { name, version } = release;
  if (shown.file === "other") {
    return failed(
      `npm has another file under ${version}, and never replaces one: release a new version (docs/releasing.md).`,
    );
  }
  if (shown.file === "none" && !accepted) {
    return failed(
      `npm refused ${version} or didn't answer, and doesn't show it. Its own error is above, and what it said of the sign-in is below. "Re-run failed jobs" is safe, even if the version appears later (docs/releasing.md).`,
    );
  }
  const lines = [
    `**[${name} ${version}](https://www.npmjs.com/package/${name}/v/${version}) is published on npm.**`,
    distTagLine(release.distTag, shown),
  ];
  if (shown.file === "none") {
    lines.push(
      "npm accepted it, and doesn't show it yet. It can take some minutes.",
    );
  }
  return {
    passed: true,
    message: accepted
      ? ""
      : `::notice::npm ended with an error, but it has ${version}, and it is this file: nothing is left to do.`,
    summary: `${lines.join("\n\n")}\n`,
  };
}

function failed(why: string): Outcome {
  return { passed: false, message: `::error::${why}`, summary: "" };
}

/** Says the version has the dist-tag only when npm shows that it does. */
function distTagLine(asked: string, shown: Shown): string {
  const tags = (shown.file === "ours" && shown.distTags) || [];
  if (tags.includes(asked)) return `Its dist-tag: \`${asked}\``;
  const others = tags.map((tag) => `\`${tag}\``).join(", ");
  const answer = others ? `npm shows ${others}` : "npm hasn't confirmed it";
  return `Dist-tag asked for: \`${asked}\`; ${answer}.`;
}

/** Asks npm itself, for 10 seconds at most. */
const askNpm: Ask = async (path) => {
  const answer = await fetch(`${REGISTRY}${path}`, {
    signal: AbortSignal.timeout(10_000),
  });
  if (answer.status === 404) return null;
  if (!answer.ok) throw new Error(`npm answered ${answer.status}.`);
  return answer.json();
};

if (import.meta.main) {
  const [name = "", tag = "", file = "", distTag = "", exitCode] =
    process.argv.slice(2);
  const release = { name, version: parseRelease(tag).exact, distTag };
  const integrity = integrityOf(readFileSync(file));
  const shown = await lookOnNpm(release, integrity, askNpm, () =>
    sleep(PAUSE_MS),
  );
  const { passed, message, summary } = outcome(
    release,
    exitCode === "0",
    shown,
  );
  if (message) process.stderr.write(`${message}\n`);
  process.stdout.write(summary);
  process.exitCode = passed ? 0 : 1;
}
