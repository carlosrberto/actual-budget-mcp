import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  ENGINES_NODE,
  isSupportedNode,
  nodeVersionProblem,
} from "./node-version.js";

describe("the Node version check", () => {
  it("lists exactly what package.json's engines says", () => {
    const manifest = JSON.parse(
      readFileSync(new URL("../package.json", import.meta.url), "utf8"),
    ) as { engines: { node: string } };
    expect(ENGINES_NODE).toBe(manifest.engines.node);
  });

  it.each([
    ["22.14.0", true],
    ["22.24.0", true],
    ["24.0.0", true],
    ["26.15.1", true],
    ["22.13.1", false],
    ["22.12.0", false],
    ["23.11.0", false],
    ["25.0.0", false],
    ["28.0.0", false],
    ["garbage", false],
  ])("says %s is supported: %s", (version, supported) => {
    expect(isSupportedNode(version)).toBe(supported);
    expect(nodeVersionProblem(version) === null).toBe(supported);
  });

  it("accepts the Node running the tests", () => {
    expect(nodeVersionProblem(process.versions.node)).toBeNull();
  });
});
