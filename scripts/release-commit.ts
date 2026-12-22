// The commit a release's image is built from, or a refusal (decision
// 0014). A tag proves nothing by itself: whoever can write to the
// repository can put one on any commit and have image.yml started on main
// for it, and the image would be attested from there. So the tag's commit
// must be on main, and must be the version the tag says, or an old commit
// could come out again as the newest release.
//
// Run by .github/workflows/image.yml, on Node alone, from main's own copy
// and not the tag's, with all of main's history fetched:
//   node scripts/release-commit.ts v0.1.2
// It prints the commit. What is built and tested is that, not the tag,
// which can move in between.

import { execFileSync } from "node:child_process";

const MAIN = "refs/remotes/origin/main";
// The two files release-please writes the version to.
const MANIFEST = ".release-please-manifest.json";
const PACKAGE = "package.json";

/** Runs git and returns what it prints; throws when it fails. */
export type Git = (...args: string[]) => string;

/** Git in the folder `cwd`. */
export function gitIn(cwd: string): Git {
  return (...args) =>
    execFileSync("git", args, { cwd, encoding: "utf8", stdio: "pipe" }).trim();
}

function versionsAt(commit: string, git: Git): unknown[] {
  const read = (path: string) =>
    JSON.parse(git("show", `${commit}:${path}`)) as Record<string, unknown>;
  return [read(MANIFEST)["."], read(PACKAGE).version];
}

/** The commit `tag` names, if it is that release's and on main. */
export function releaseCommit(tag: string, git: Git): string {
  // An annotated tag is an object of its own; ^{commit} is what it names.
  const commit = git("rev-parse", "--verify", `refs/tags/${tag}^{commit}`);
  // Compared, not asked with --is-ancestor, whose answer is an exit code
  // that a failure of git could be taken for.
  const onMain = git("rev-list", MAIN).split("\n").includes(commit);
  if (!onMain) throw new Error(`${tag} isn't a commit of main.`);
  for (const version of versionsAt(commit, git)) {
    if (`v${version}` !== tag) {
      throw new Error(`${tag} is on a commit of version ${version}.`);
    }
  }
  return commit;
}

if (import.meta.main) {
  const [tag = ""] = process.argv.slice(2);
  process.stdout.write(`${releaseCommit(tag, gitIn(process.cwd()))}\n`);
}
