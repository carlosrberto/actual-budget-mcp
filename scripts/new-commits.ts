// Where the commits that a push or a pull request brings begin, for
// commitlint's --from. Prints the commit before them, or nothing when that
// can't be told, and then the whole history is checked: a new branch has none
// (GitHub sends zeros), and after a force push the old one is no longer in
// any branch, so it isn't in the clone.
//
// Run by .github/workflows/commits.yml, with every branch fetched:
//   node scripts/new-commits.ts <commit before>

import { type Git, gitIn } from "./release-commit.ts";

/** `before`, if it is a commit of this clone; if not, nothing. */
export function lastChecked(before: string, git: Git): string {
  // Only an id: a name, or an option, is a mistake in the workflow.
  if (!/^[0-9a-f]{40}$/.test(before)) {
    throw new Error("The commit before must be a full commit id.");
  }
  try {
    git("cat-file", "-e", `${before}^{commit}`);
    return before;
  } catch {
    return "";
  }
}

if (import.meta.main) {
  const [before = ""] = process.argv.slice(2);
  process.stdout.write(`${lastChecked(before, gitIn(process.cwd()))}\n`);
}
