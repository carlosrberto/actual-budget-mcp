// The rules for a commit message that commitlint doesn't bring, as rules of
// its own kind: plain functions over the parsed message. commitlint.config.ts
// turns them on.

/** What these rules read of the message commitlint parsed. */
export interface CommitMessage {
  readonly header: string | null;
  /** All of it, as it was given. */
  readonly raw: string;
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

// As a trailer is written: at the very start of its line. Indented or quoted,
// it is an example.
const CO_AUTHOR = /^co-authored-by\s*:/i;

// Only an emoji may come before it. It counts where a paragraph begins: prose
// wrapped at 72 can have a line that begins with these words.
const GENERATED = /^(\p{Extended_Pictographic}\uFE0F?\s*)?generated with\b/iu;

// GitHub adds these by itself when a bot's pull request is squashed: this
// repository's app, which opens the releases and the dependency updates
// (decision 0014), and GitHub Actions. Whole lines, since an AI agent can be
// a bot on GitHub too.
const BOTS = new Set([
  "Co-authored-by: actual-budget-mcp-bot[bot] <372115224+actual-budget-mcp-bot[bot]@users.noreply.github.com>",
  "Co-authored-by: github-actions[bot] <41898282+github-actions[bot]@users.noreply.github.com>",
]);

/** No line says who else, or what tool, wrote the commit. */
export function attribution({ raw }: CommitMessage): Outcome {
  // `raw` still has git's comments and the diff of `git commit --verbose`, but
  // all their lines begin with a character that neither pattern takes.
  const lines = raw.split(/\r?\n/).map((line) => line.trimEnd());
  const refused = lines.filter(
    (line, index) =>
      (CO_AUTHOR.test(line) && !BOTS.has(line)) ||
      (GENERATED.test(line) && !lines[index - 1]),
  );
  if (refused.length === 0) return [true];
  return [
    false,
    `no Co-Authored-By or "Generated with" line, for a person or a tool; delete: ${refused.join(" | ")}`,
  ];
}
