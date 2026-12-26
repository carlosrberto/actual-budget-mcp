import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// Through commitlint itself, with the repository's configuration, as the
// parser and which rules are on are half of what is decided.
const ROOT = fileURLToPath(new URL("..", import.meta.url));
const COMMITLINT = fileURLToPath(
  new URL("../node_modules/@commitlint/cli/cli.js", import.meta.url),
);

function check(message: string): { passes: boolean; output: string } {
  try {
    const output = execFileSync(
      process.execPath,
      [COMMITLINT, "--no-color", "--verbose"],
      { cwd: ROOT, input: message, encoding: "utf8", stdio: "pipe" },
    );
    return { passes: true, output };
  } catch (thrown) {
    return { passes: false, output: (thrown as { stdout: string }).stdout };
  }
}

const RELEASE_BODY = `:robot: I have created a release *beep* *boop*
---

### Features

* **tools:** a line far longer than a hundred characters, with its links ([#29](https://github.com/carlosrberto/actual-budget-mcp/issues/29)) ([0b05d5e](https://github.com/carlosrberto/actual-budget-mcp/commit/0b05d5e))

---
This PR was generated with [Release
Please](https://github.com/googleapis/release-please).

Co-authored-by: actual-budget-mcp-bot[bot] <372115224+actual-budget-mcp-bot[bot]@users.noreply.github.com>`;

describe("a commit message", () => {
  it.each([
    ["a type and a summary", "docs: say how it works"],
    ["a scope, and a squashed PR's number", "fix(tools): count once (#12)"],
    [
      "a breaking change",
      "feat(auth)!: ask again\n\nBREAKING CHANGE: sign in.",
    ],
    ["Renovate's", "chore(deps): update development tools"],
    ["Renovate's for what ships", "fix(deps): update dependency zod to v4.6.8"],
    ["release-please's", `chore(main): release 0.6.0 (#32)\n\n${RELEASE_BODY}`],
    ["a fixup", "fixup! fix(tools): count once"],
    ["a squash", "squash! fix(tools): count once"],
    ["an amend", "amend! fix(tools): count once"],
    ["a revert", 'Revert "fix(tools): count once"\n\nThis reverts commit 1.'],
    ["a revert undone", 'Reapply "fix(tools): count once"'],
    ["a merge", "Merge branch 'main' into feat/a"],
    ["a pull request's merge", "Merge pull request #1 from a/b"],
    [
      "GitHub's own merge of a pull request, to test it",
      `Merge ${"a".repeat(40)} into ${"b".repeat(40)}`,
    ],
    [
      "GitHub Actions' line, added by a squash",
      "chore(main): release 0.1.0 (#15)\n\nCo-authored-by: github-actions[bot] <41898282+github-actions[bot]@users.noreply.github.com>",
    ],
    ["the words inside a sentence", "docs: a\n\nIt is generated with care."],
    [
      "the words at the start of a wrapped line",
      "docs: say where the list comes from\n\nThe list of tools is\ngenerated with the script.",
    ],
    ["the words in a list", "docs: x\n\n- generated with a script now"],
    [
      "an indented example of the line",
      "docs: the rule\n\nRefuse a line such as\n  Co-authored-by: X\nin a message.",
    ],
    ["a quoted example of the line", "docs: the rule\n\n> Co-authored-by: X"],
  ])("passes with %s", (_, message) => {
    expect(check(message)).toMatchObject({ passes: true });
  });

  it.each([
    ["no type", "Update stuff"],
    ["no space after the colon", "fix:count once"],
    ["no summary", "fix(tools): "],
    ["an empty scope", "fix(): count once"],
    ["prose that begins as git's", "Merge the two readers"],
    ["prose about a revert", "revert the reader"],
  ])("is refused with %s", (_, message) => {
    const { passes, output } = check(message);
    expect(passes).toBe(false);
    expect(output).toContain("the subject must be `type: summary`");
  });

  it("is refused with a type that isn't on the list", () => {
    const { passes, output } = check("feature: count once");
    expect(passes).toBe(false);
    expect(output).toContain("type must be one of");
  });

  it.each([
    ["over 72 characters", `fix: ${"a".repeat(80)}`, "header-max-length"],
    ["with a capital", "fix: Count once", "subject-case"],
    ["with a final period", "fix: count once.", "subject-full-stop"],
  ])("passes with a warning on a subject %s", (_, message, rule) => {
    const { passes, output } = check(message);
    expect(passes).toBe(true);
    expect(output).toContain(rule);
  });

  it.each([
    "Co-Authored-By: An Assistant <noreply@example.com>",
    "co-authored-by: A Person <person@example.com>",
    "Co-authored-by: other[bot] <1+other[bot]@users.noreply.github.com>",
    "Generated with [A Tool](https://example.com)",
    "🤖 GENERATED WITH A Tool",
  ])("is refused with the line %s, which it names", (line) => {
    for (const subject of ["fix: count once", "fixup! fix: count once"]) {
      const { passes, output } = check(`${subject}\n\nWhy.\n\n${line}`);
      expect(passes).toBe(false);
      expect(output).toContain(`delete: ${line}`);
    }
  });

  it.each([
    ["right under another line", "Why.\nCo-Authored-By: A <a@example.com>"],
    [
      "with Windows' line ends",
      "Why.\r\n\r\nCo-Authored-By: A <a@example.com>",
    ],
    [
      "after a bot's",
      "Co-authored-by: github-actions[bot] <41898282+github-actions[bot]@users.noreply.github.com>\nCo-authored-by: A <a@example.com>",
    ],
  ])("is refused with a co-author %s", (_, body) => {
    const { passes, output } = check(`fix: count once\n\n${body}`);
    expect(passes).toBe(false);
    expect(output).toContain("delete: Co-");
  });
});
