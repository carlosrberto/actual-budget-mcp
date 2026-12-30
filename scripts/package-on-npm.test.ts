import { describe, expect, it, vi } from "vitest";
import {
  type Ask,
  integrityOf,
  isSameFile,
  lookOnNpm,
  outcome,
  type Shown,
  tagsOf,
} from "./package-on-npm.js";

const integrity = integrityOf(Buffer.from("a package"));
const release = { name: "@someone/thing", version: "0.2.0", distTag: "latest" };
const VERSION = "/@someone%2fthing/0.2.0";
const TAGS = "/-/package/@someone%2fthing/dist-tags";

/** npm, answering each question with the next of its answers. */
function npm(answers: Record<string, unknown[]>): Ask {
  return async (path) => {
    const answer = answers[path]?.shift();
    if (answer === undefined) throw new Error(`Not expected: ${path}`);
    if (answer instanceof Error) throw answer;
    return answer;
  };
}

describe("integrityOf", () => {
  it("is npm's: sha512, in base64", () => {
    expect(integrityOf(Buffer.from(""))).toBe(
      "sha512-z4PhNX7vuL3xVChQ1m2AB9Yg5AULVxXcg/SpIdNs6c5H0NE8XYXysP+DGNKHfuwvY7kxvUdBeoGlODJ6+SfaPg==",
    );
  });
});

describe("isSameFile", () => {
  it("knows our file from another", () => {
    expect(isSameFile({ dist: { integrity } }, integrity)).toBe(true);
    expect(isSameFile({ dist: { integrity: "sha512-x" } }, integrity)).toBe(
      false,
    );
  });

  it.each([{}, { dist: {} }, "text"])("can't tell from %j", (published) => {
    expect(() => isSameFile(published, integrity)).toThrow("didn't say");
  });
});

describe("tagsOf", () => {
  it("gives the version's own dist-tags", () => {
    const tags = { latest: "0.2.0", next: "0.3.0-rc.1", older: "0.1.1" };
    expect(tagsOf(tags, "0.2.0")).toEqual(["latest"]);
    expect(tagsOf(tags, "0.1.0")).toEqual([]);
    expect(tagsOf(null, "0.1.0")).toEqual([]);
  });
});

describe("lookOnNpm", () => {
  const pause = () => Promise.resolve();

  it("finds the version at once, without waiting", async () => {
    const waited = vi.fn(pause);
    const ask = npm({
      [VERSION]: [{ dist: { integrity } }],
      [TAGS]: [{ latest: "0.2.0" }],
    });
    expect(await lookOnNpm(release, integrity, ask, waited)).toEqual({
      file: "ours",
      distTags: ["latest"],
    });
    expect(waited).not.toHaveBeenCalled();
  });

  it("looks again while npm doesn't show it, or doesn't answer", async () => {
    const waited = vi.fn(pause);
    const ask = npm({
      [VERSION]: [
        null,
        new Error("npm answered 503."),
        { dist: { integrity } },
      ],
      [TAGS]: [{}],
    });
    expect(await lookOnNpm(release, integrity, ask, waited)).toEqual({
      file: "ours",
      distTags: [],
    });
    expect(waited).toHaveBeenCalledTimes(2);
  });

  it("has found it even when npm doesn't tell its dist-tags", async () => {
    const ask = npm({
      [VERSION]: [{ dist: { integrity } }],
      [TAGS]: [new Error("too slow")],
    });
    expect(await lookOnNpm(release, integrity, ask, pause)).toEqual({
      file: "ours",
      distTags: null,
    });
  });

  it("gives up in the end", async () => {
    const ask = vi.fn<Ask>(async () => null);
    expect(await lookOnNpm(release, integrity, ask, pause)).toEqual({
      file: "none",
    });
    expect(ask).toHaveBeenCalledTimes(10);
  });

  it("stops at another file under that number", async () => {
    const ask = npm({ [VERSION]: [{ dist: { integrity: "sha512-other" } }] });
    expect(await lookOnNpm(release, integrity, ask, pause)).toEqual({
      file: "other",
    });
  });
});

describe("outcome", () => {
  const ours: Shown = { file: "ours", distTags: ["latest"] };
  const none: Shown = { file: "none" };
  const other: Shown = { file: "other" };

  // The table of decision 0048.
  it.each([
    { npm: "passed", shown: ours, passed: true, says: "" },
    { npm: "passed", shown: none, passed: true, says: "" },
    { npm: "failed", shown: ours, passed: true, says: "::notice::" },
    { npm: "failed", shown: none, passed: false, says: "::error::npm refused" },
    { npm: "passed", shown: other, passed: false, says: "::error::npm has" },
    { npm: "failed", shown: other, passed: false, says: "::error::npm has" },
  ])("npm $npm and shows $shown.file: passed is $passed", (row) => {
    const result = outcome(release, row.npm === "passed", row.shown);
    expect(result.passed).toBe(row.passed);
    expect(result.message.startsWith(row.says)).toBe(true);
    expect(result.message === "").toBe(row.says === "");
    expect(result.summary.includes("is published on npm")).toBe(row.passed);
    // GitHub reads a workflow command from one line.
    expect(result.message).not.toContain("\n");
  });

  it("says when npm doesn't show what it accepted", () => {
    expect(outcome(release, true, none).summary).toContain("doesn't show it");
    expect(outcome(release, true, ours).summary).not.toContain("show it");
  });

  it.each<[Shown, string]>([
    [ours, "Its dist-tag: `latest`"],
    [
      { file: "ours", distTags: null },
      "Dist-tag asked for: `latest`; npm hasn't confirmed it.",
    ],
    [
      { file: "ours", distTags: [] },
      "Dist-tag asked for: `latest`; npm hasn't confirmed it.",
    ],
    [
      { file: "ours", distTags: ["older"] },
      "Dist-tag asked for: `latest`; npm shows `older`.",
    ],
    [none, "Dist-tag asked for: `latest`; npm hasn't confirmed it."],
  ])("names the dist-tag, given %j", (shown, line) => {
    expect(outcome(release, true, shown).summary).toContain(`\n${line}\n`);
  });
});
