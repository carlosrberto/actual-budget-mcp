import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { lastChecked } from "./new-commits.js";
import { type Git, gitIn } from "./release-commit.js";

const root = mkdtempSync(join(tmpdir(), "abm-new-commits-"));
let git: Git;

beforeAll(() => {
  const run = gitIn(root);
  git = (...args) =>
    run(
      ...["-c", "user.name=User", "-c", "user.email=user@example.com"],
      ...["-c", "commit.gpgsign=false"],
      ...args,
    );
  git("init", "--initial-branch=main");
  git("commit", "--allow-empty", "-m", "docs: one");
  git("commit", "--allow-empty", "-m", "docs: two");
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("lastChecked", () => {
  it("gives the commit before, when it is there", () => {
    const before = git("rev-parse", "HEAD~1");
    expect(lastChecked(before, git)).toBe(before);
  });

  it.each([
    ["a new branch", "0".repeat(40)],
    ["a force push, whose old commit is gone", "1".repeat(40)],
  ])("gives nothing for %s", (_, before) => {
    expect(lastChecked(before, git)).toBe("");
  });

  it.each(["", "main", "--all"])("refuses %j, not a commit's id", (before) => {
    expect(() => lastChecked(before, git)).toThrow("a full commit id");
  });
});
