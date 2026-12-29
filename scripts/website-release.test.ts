import { describe, expect, it } from "vitest";
import { isNewest } from "./website-release.js";

describe("isNewest", () => {
  it("is the newest full release, whether or not git lists it yet", () => {
    expect(isNewest("v0.8.0", ["v0.7.0", "v0.8.0"])).toBe(true);
    expect(isNewest("v0.10.0", ["v0.9.3"])).toBe(true);
    expect(isNewest("v0.1.0", [])).toBe(true);
  });

  it("isn't a pre-release, even of the newest version", () => {
    expect(isNewest("v0.8.0-rc.1", ["v0.7.0", "v0.8.0-rc.1"])).toBe(false);
  });

  it("isn't a patch to an older minor, or an older release again", () => {
    expect(isNewest("v0.7.1", ["v0.7.0", "v0.7.1", "v0.8.0"])).toBe(false);
    expect(isNewest("v0.8.0", ["v0.8.0", "v0.8.1"])).toBe(false);
  });

  it("isn't held back by a pre-release or a stray tag", () => {
    const others = ["v0.7.1", "v0.8.0-rc.1", "nightly", "v9.9.9+x"];
    expect(isNewest("v0.7.1", others)).toBe(true);
  });

  it("refuses what isn't a release's tag", () => {
    expect(() => isNewest("main", [])).toThrow("Not a release's tag");
  });
});
