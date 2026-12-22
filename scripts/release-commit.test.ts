import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Git, gitIn, releaseCommit } from "./release-commit.js";

// Real git, as what it says about a tag is the point. `clone` is fetched
// as actions/checkout does with fetch-depth 0: every branch and tag.
const root = mkdtempSync(join(tmpdir(), "abm-release-commit-"));
const origin = join(root, "origin");
let clone: Git;
let released: string;

function commit(git: Git, manifest: string, version = manifest): string {
  writeFileSync(
    join(origin, ".release-please-manifest.json"),
    JSON.stringify({ ".": manifest }),
  );
  writeFileSync(join(origin, "package.json"), JSON.stringify({ version }));
  git("add", "-A");
  git("commit", "--allow-empty", "-m", `at ${manifest}`);
  return git("rev-parse", "HEAD");
}

beforeAll(() => {
  mkdirSync(origin);
  const run = gitIn(origin);
  const git: Git = (...args) =>
    run(
      ...["-c", "user.name=User", "-c", "user.email=user@example.com"],
      ...["-c", "commit.gpgsign=false", "-c", "tag.gpgsign=false"],
      ...args,
    );
  git("init", "--initial-branch=main");

  commit(git, "0.1.0");
  git("tag", "v9.0.0"); // an old commit, as a new version
  git("tag", "-a", "v9.0.1", "-m", "the same, annotated");
  commit(git, "0.3.0", "0.2.9");
  git("tag", "v0.3.0"); // the manifest says so, package.json doesn't
  git("tag", "v0.2.9"); // and the other way round
  released = commit(git, "0.2.0");
  git("tag", "v0.2.0");
  commit(git, "0.2.1-rc.1");
  git("tag", "-a", "v0.2.1-rc.1", "-m", "annotated");
  commit(git, "0.2.1-rc.1"); // main goes on after a release

  git("checkout", "-b", "other");
  commit(git, "0.4.0");
  git("tag", "v0.4.0");
  commit(git, "0.4.1");
  git("tag", "-a", "v0.4.1", "-m", "annotated");
  git("checkout", "--orphan", "alone");
  commit(git, "0.5.0");
  git("tag", "v0.5.0");
  git("checkout", "main");

  gitIn(root)("clone", origin, "clone");
  clone = gitIn(join(root, "clone"));
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("releaseCommit", () => {
  it("gives the commit of a release on main, though main went on", () => {
    expect(releaseCommit("v0.2.0", clone)).toBe(released);
  });

  it("gives the commit an annotated tag names, not the tag's own id", () => {
    const tag = clone("rev-parse", "refs/tags/v0.2.1-rc.1");
    const named = clone("rev-parse", "origin/main~1");
    expect(tag).not.toBe(named);
    expect(releaseCommit("v0.2.1-rc.1", clone)).toBe(named);
  });

  it.each([
    ["a branch's commit", "v0.4.0"],
    ["a branch's commit, annotated", "v0.4.1"],
    ["a history of its own", "v0.5.0"],
  ])("refuses a tag on %s, whatever version it says", (_, tag) => {
    expect(() => releaseCommit(tag, clone)).toThrow("isn't a commit of main");
  });

  it.each([
    ["an old commit as a new version", "v9.0.0", "0.1.0"],
    ["the same with an annotated tag", "v9.0.1", "0.1.0"],
    ["what package.json says otherwise", "v0.3.0", "0.2.9"],
    ["what the manifest says otherwise", "v0.2.9", "0.3.0"],
  ])("refuses %s", (_, tag, version) => {
    expect(() => releaseCommit(tag, clone)).toThrow(
      `is on a commit of version ${version}`,
    );
  });

  it("refuses a tag that isn't there, a branch, and no tag", () => {
    for (const name of ["v7.0.0", "main", ""]) {
      expect(() => releaseCommit(name, clone)).toThrow();
    }
  });

  it("refuses when it can't see main", () => {
    // As with a fetch of the tag alone.
    const noMain: Git = (...args) =>
      clone(...args.map((arg) => arg.replace("origin/main", "origin/none")));
    expect(() => releaseCommit("v0.2.0", noMain)).toThrow();
  });
});
