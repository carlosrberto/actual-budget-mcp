import { describe, expect, it } from "vitest";
import { checkPackable } from "./packable.js";

const NAME = "@example/server";
const manifest = (change: object) =>
  JSON.stringify({ name: NAME, version: "0.6.0", ...change });

describe("checkPackable", () => {
  it("lets the public package through", () => {
    checkPackable(NAME, manifest({}));
    checkPackable(NAME, manifest({ private: false }));
  });

  it.each([
    ["another name", { name: "server" }],
    ["no name", { name: undefined }],
    ["a private package", { private: true }],
  ])("refuses %s, naming the version", (_, change) => {
    expect(() => checkPackable(NAME, manifest(change))).toThrow(
      "0.6.0 can't be on npm",
    );
  });

  it("refuses what isn't a package.json", () => {
    expect(() => checkPackable(NAME, "")).toThrow();
  });
});
