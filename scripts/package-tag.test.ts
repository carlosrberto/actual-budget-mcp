import { describe, expect, it } from "vitest";
import {
  checkUnpublished,
  packageTag,
  run,
  versionsIn,
} from "./package-tag.js";

describe("packageTag", () => {
  it("gives the newest release `latest`", () => {
    expect(packageTag("v0.1.0", ["v0.1.0"])).toBe("latest");
    expect(packageTag("v0.10.0", ["v0.9.9", "v0.10.0"])).toBe("latest");
  });

  it.each(["v0.2.0-rc.1", "v9.0.0-beta"])("gives %s `next`", (tag) => {
    expect(packageTag(tag, ["v0.1.0", tag])).toBe("next");
  });

  it.each(["v0.1.2", "v0.2.0", "v1.0.0"])(
    "never takes `latest` back from %s",
    (newer) => {
      expect(packageTag("v0.1.1", ["v0.1.1", newer])).toBe("older");
    },
  );

  it.each(["v0.6.0-rc.2", "v0.7.0-rc.1", "v0.6.0", "v0.7.0"])(
    "never takes `next` back from %s",
    (newer) => {
      expect(packageTag("v0.6.0-rc.1", ["v0.6.0-rc.1", newer])).toBe("older");
    },
  );

  it("isn't held back by a pre-release or a stray tag", () => {
    const others = ["v0.2.0-rc.1", "v9", "nightly", "v0.3.0^{}"];
    expect(packageTag("v0.1.1", ["v0.1.1", ...others])).toBe("latest");
  });

  it("refuses what isn't a release's tag", () => {
    expect(() => packageTag("main", [])).toThrow("Not a release's tag");
  });
});

describe("checkUnpublished", () => {
  it("refuses a version npm has", () => {
    expect(() => checkUnpublished("v0.1.0", ["0.1.0", "0.1.1"])).toThrow(
      "0.1.0 is on npm",
    );
  });

  it("lets one through that it doesn't have, whatever else is there", () => {
    checkUnpublished("v0.1.0", []);
    checkUnpublished("v0.1.0", ["0.0.0-stage", "0.1.0-rc.1", "10.1.0"]);
  });
});

describe("versionsIn", () => {
  it("reads a list, a lone version, and none", () => {
    expect(versionsIn('["0.1.0","0.1.1"]')).toEqual(["0.1.0", "0.1.1"]);
    expect(versionsIn('"0.0.0-stage"')).toEqual(["0.0.0-stage"]);
    expect(versionsIn("[]")).toEqual([]);
  });

  it.each(['{"error":{}}', "", "null", "[1]"])("refuses %j", (answer) => {
    expect(() => versionsIn(answer)).toThrow();
  });
});

describe("run", () => {
  it("checks against npm's versions", () => {
    expect(run(["check", "v0.1.1"], '"0.1.0"')).toBe("");
    expect(() => run(["check", "v0.1.0"], '"0.1.0"')).toThrow("is on npm");
  });

  it("chooses from git's list, and knows no other command", () => {
    expect(run(["choose", "v0.1.0"], "a\trefs/tags/v0.1.1\n")).toBe("older\n");
    expect(() => run(["v0.1.0"], "")).toThrow("Unknown command");
  });
});
