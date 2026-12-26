// The rules for a commit message that commitlint doesn't bring, as rules of
// its own kind: plain functions over the parsed message. commitlint.config.ts
// turns them on.

/** What these rules read of the message commitlint parsed. */
export interface CommitMessage {
  readonly header: string | null;
  readonly body: string | null;
  readonly footer: string | null;
}

/** Whether the message passes, and what to say if not. */
export type Outcome = [passes: boolean, problem?: string];

const CONVENTIONAL = /^[a-z]+(\([^()]+\))?!?: \S/i;

// The subjects git, or GitHub's buttons, write by themselves.
const AUTOMATIC =
  /^((fixup|squash|amend)! |(Revert|Reapply) "|Merge ((remote-tracking )?branch(es)?|tags?|commits?|pull request) |Merge [0-9a-f]{40} into )/;

/** The subject is `type(scope): summary`, or one that git writes itself. */
export function subjectShape({ header }: CommitMessage): Outcome {
  const subject = header ?? "";
  if (CONVENTIONAL.test(subject) || AUTOMATIC.test(subject)) return [true];
  return [
    false,
    "the subject must be `type: summary` or `type(scope): summary`, such as `fix(tools): count a split once`",
  ];
}

// At the start of a line, after a bullet or an emoji at most: release-please
// writes "This PR was generated with" in its releases.
const ATTRIBUTION =
  /^[^\p{L}\p{N}\n]*(co-authored-by\s*:|generated with\b).*$/gimu;

// GitHub adds these by itself when a bot's pull request is squashed: this
// repository's app, which opens the releases and the dependency updates
// (decision 0014), and GitHub Actions. Whole lines, since an AI agent can be
// a bot on GitHub too.
const BOTS = new Set([
  "Co-authored-by: actual-budget-mcp-bot[bot] <372115224+actual-budget-mcp-bot[bot]@users.noreply.github.com>",
  "Co-authored-by: github-actions[bot] <41898282+github-actions[bot]@users.noreply.github.com>",
]);

/** No line says who else, or what tool, wrote the commit. */
export function attribution({ header, body, footer }: CommitMessage): Outcome {
  // Not commitlint's `raw`, which still has git's comments, and the diff that
  // `git commit --verbose` shows.
  const text = [header, body, footer].filter(Boolean).join("\n");
  const lines = (text.match(ATTRIBUTION) ?? [])
    .map((line) => line.trim())
    .filter((line) => !BOTS.has(line));
  if (lines.length === 0) return [true];
  return [
    false,
    `no Co-Authored-By or "Generated with" line, for a person or a tool; delete: ${lines.join(" | ")}`,
  ];
}
