import { describe, expect, it } from "vitest";
import { compare, parse, parseRelease, tagsIn } from "./release-tag.js";

describe("parse", () => {
  it("reads a release and a pre-release", () => {
    expect(parse("v1.2.3")).toMatchObject({ major: 1, minor: 2, patch: 3 });
    expect(parse("v0.1.0-rc.1")?.pre).toBe("rc.1");
    expect(parseRelease("v0.1.0-rc.1").exact).toBe("0.1.0-rc.1");
  });

  it("is null for another tag, which parseRelease refuses", () => {
    expect(parse("nightly")).toBeNull();
    expect(() => parseRelease("nightly")).toThrow("Not a release's tag");
  });
});

describe("compare", () => {
  const order = (a: string, b: string) =>
    Math.sign(compare(parseRelease(a), parseRelease(b)));

  it("orders by major, then minor, then patch, as numbers", () => {
    expect(order("v1.0.0", "v0.9.9")).toBe(1);
    expect(order("v0.9.0", "v0.10.0")).toBe(-1);
    expect(order("v0.1.10", "v0.1.9")).toBe(1);
    expect(order("v0.1.1", "v0.1.1")).toBe(0);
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
