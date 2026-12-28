import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  ENGINES_NODE,
  isSupportedNode,
  nodeVersionProblem,
} from "./node-version.js";

const read = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

describe("the image's Node", () => {
  // Otherwise the suite would run on one Node and the image on another.
  it("is the one package.json pins for the tests, in every stage", () => {
    const { volta } = JSON.parse(read("package.json")) as {
      volta: { node: string };
    };
    const bases = [...read("Dockerfile").matchAll(/^FROM .*?(node:\S+)/gm)];
    const images = new Set(bases.map((match) => match[1]));
    expect(bases.length).toBeGreaterThan(0);
    expect(images.size).toBe(1);
    expect([...images][0]).toMatch(
      new RegExp(`^node:${volta.node}-slim@sha256:[0-9a-f]{64}$`),
    );
  });
});

describe("mise.toml", () => {
  // Whole, so that a task or a variable fails too: tools alone load in mise
  // without trust, and the pnpm scripts are the one way to run things.
  it("names package.json's Node and pnpm, and nothing else", () => {
    const { volta, packageManager } = JSON.parse(read("package.json")) as {
      volta: { node: string };
      packageManager: string;
    };
    const lines = read("mise.toml")
      .split("\n")
      .filter((line) => line !== "" && !line.startsWith("#"));
    expect(lines).toEqual([
      "[tools]",
      `node = "${volta.node}"`,
      `pnpm = "${packageManager.replace(/^pnpm@/, "")}"`,
    ]);
  });
});

describe("the Node version check", () => {
  it("lists exactly what package.json's engines says", () => {
    const manifest = JSON.parse(
      readFileSync(new URL("../package.json", import.meta.url), "utf8"),
    ) as { engines: { node: string } };
    expect(ENGINES_NODE).toBe(manifest.engines.node);
  });

  it.each([
    ["26.0.0", true],
    ["26.15.1", true],
    ["22.14.0", false],
    ["24.14.0", false],
    ["25.9.0", false],
    ["27.0.0", false],
    ["28.0.0", false],
    ["garbage", false],
  ])("says %s is supported: %s", (version, supported) => {
    expect(isSupportedNode(version)).toBe(supported);
    expect(nodeVersionProblem(version) === null).toBe(supported);
  });

  it.runIf(process.env.CI)("runs in CI on the exact Node pinned", () => {
    const { volta } = JSON.parse(read("package.json")) as {
      volta: { node: string };
    };
    expect(process.versions.node).toBe(volta.node);
  });

  it("accepts the Node running the tests", () => {
    expect(nodeVersionProblem(process.versions.node)).toBeNull();
  });
});
