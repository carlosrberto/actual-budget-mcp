import { describe, expect, it } from "vitest";
import { checkUnpublished, imageTags, run, tagsIn } from "./image-tags.js";

describe("imageTags", () => {
  it("gives a release its exact and its minor version", () => {
    expect(imageTags("v0.1.0", ["v0.1.0"])).toEqual(["0.1.0", "0.1"]);
    expect(imageTags("v1.12.3", ["v1.12.2", "v1.12.3"])).toEqual([
      "1.12.3",
      "1.12",
    ]);
  });

  it.each(["v0.2.0-rc.1", "v0.2.1-beta"])(
    "never moves the minor tag to the pre-release %s",
    (tag) => {
      expect(imageTags(tag, ["v0.2.0", tag])).toEqual([tag.slice(1)]);
      expect(imageTags(tag, [tag])).toEqual([tag.slice(1)]);
    },
  );

  it("doesn't move the minor tag back to an older release", () => {
    expect(imageTags("v0.1.9", ["v0.1.9", "v0.1.10"])).toEqual(["0.1.9"]);
  });

  it("isn't held back by another minor, a pre-release or a stray tag", () => {
    const others = ["v0.2.5", "v1.1.7", "v0.1.2-rc.1", "v0.1.9+x", "nightly"];
    expect(imageTags("v0.1.1", others)).toEqual(["0.1.1", "0.1"]);
  });

  it.each(["", "0.1.0", "v0.1", "v01.1.0", "v0.1.0+build", "v0.1.0 x", "main"])(
    "refuses %j",
    (tag) => {
      expect(() => imageTags(tag, [])).toThrow("Not a release's tag");
    },
  );
});

describe("checkUnpublished", () => {
  it("refuses a release whose exact tag names an image", () => {
    const published = ["0.1", "0.1.0", "0.1.1"];
    expect(() => checkUnpublished("v0.1.0", published)).toThrow(
      "0.1.0 already names an image",
    );
  });

  it("lets one through that has none, whatever else is published", () => {
    checkUnpublished("v0.1.0", []);
    checkUnpublished("v0.1.0", ["0.1", "0.1.0-rc.1", "0.1.01", "10.1.0"]);
  });

  it("refuses what isn't a release's tag", () => {
    expect(() => checkUnpublished("main", [])).toThrow("Not a release's tag");
  });
});

describe("run", () => {
  it("checks against published tags, one a line", () => {
    expect(run(["check", "v0.1.1"], "0.1.0\n0.1\n")).toBe("");
    expect(() => run(["check", "v0.1.0"], "0.1.0\n0.1\n")).toThrow("already");
  });

  it("chooses from git's list, and knows no other command", () => {
    expect(run(["choose", "v0.1.0"], "a\trefs/tags/v0.1.1\n")).toBe("0.1.0\n");
    expect(() => run(["v0.1.0"], "")).toThrow("Unknown command");
  });
});

describe("tagsIn", () => {
  it("reads the names git prints, and nothing from no tags", () => {
    expect(tagsIn("abc\trefs/tags/v0.1.0\ndef\trefs/tags/v0.1.0^{}\n")).toEqual(
      ["v0.1.0", "v0.1.0^{}"],
    );
    expect(tagsIn("")).toEqual([]);
  });
});
